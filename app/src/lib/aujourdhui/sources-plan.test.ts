import { beforeEach, describe, expect, it } from 'vitest'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { ouvrirBase, type BD } from '../db'
import { semerBase } from '../db/base'
import { MOIS_SANS_RELEVE_CARTE, semerDemo } from '../db/demo'
import * as s from '../db/schema'
import { annuler } from '../journal'
import { operationsEntre } from '../analyses'
import { flux } from '../ledger/definitions'
import { CLE_PLAN, conclusionPlan, figerPlan, lirePlan, MOIS_DU_PLAN, passageEnCents, planDeRedressement, planPropose, SEUIL_RETARD_CENTS, suiviPlan } from './sources-plan'
import { evaluer } from './moteur'
import { construireBase } from '../simulateur/base'
import { serieMensuelle } from '../simulateur/lecture'

// Notre plan (revue, chantier C6) sur la démo : famille fictive, relevés d'octobre 2025 à novembre 2026, boni en janvier,
// relevé Visa d'août 2026 manquant. Le plan figé le 10 juin 2026 part des relevés jusqu'à mai : juin à novembre se suivent.
let bd: BD
const FIGE = '2026-06-10'
const JOUR = '2026-12-06'

beforeEach(() => {
  bd = ouvrirBase(':memory:').bd
  migrate(bd, { migrationsFolder: path.resolve(__dirname, '../../../drizzle') })
  semerBase(bd)
  semerDemo(bd)
})

const fluxDe = (m: string) => flux(operationsEntre(bd, `${m}-01`, `${m}-31`))
const depense = (date: string, cents: number) =>
  bd.insert(s.operation).values({ id: `test-${date}-${cents}`, compteId: 'demo-cheques', dateOperation: date, montantCents: -cents, descriptionMasquee: 'ACHAT TEST', categorieId: 'magasinage', nature: 'depense' }).run()

describe('Notre plan figé (C6)', () => {
  it('sans plan : rien n’est suivi, le détecteur se tait, et l’écran propose de figer', () => {
    expect(lirePlan(bd)).toBeNull()
    expect(suiviPlan(bd, JOUR)).toBeNull()
    expect(planDeRedressement(bd, JOUR)).toBeNull()
    expect(conclusionPlan(null).titre).toMatch(/figez/)
    expect(planPropose(bd, JOUR)?.cibles).toHaveLength(MOIS_DU_PLAN)
  })

  it('figer enregistre 36 cibles dans parametre « plan », journalisées et annulables ; refaire les remplace', () => {
    const p = figerPlan(bd, 'houssein', FIGE)
    expect(p.cibles).toHaveLength(MOIS_DU_PLAN)
    expect(p.cibles[0].mois).toBe('2026-06')
    expect(p.nom).toBe('Vos mesures')
    expect(p.versionMoteur).toBe('2026-12+revue')
    expect(lirePlan(bd)).toEqual(p)
    const j1 = bd.select().from(s.journal).where(eq(s.journal.entiteId, CLE_PLAN)).all()
    expect(j1.map((j) => j.resume)).toEqual([expect.stringMatching(/^Figer le plan : « Vos mesures », 36 mois dès juin 2026/)])
    const q = figerPlan(bd, 'houssein', JOUR)
    expect(q.cibles[0].mois).toBe('2026-12')
    const j2 = bd.select().from(s.journal).where(eq(s.journal.entiteId, CLE_PLAN)).all()
    expect(j2.at(-1)!.resume).toMatch(/^Refaire le plan/)
    annuler(bd, j2.at(-1)!.id, 'houssein')
    expect(lirePlan(bd)?.cibles[0].mois).toBe('2026-06')
  })

  it('la cible d’un mois ne change pas quand de nouveaux relevés arrivent', () => {
    figerPlan(bd, 'houssein', FIGE)
    const avant = suiviPlan(bd, JOUR)!.mois.map((m) => [m.mois, m.cibleCents])
    // Une grosse dépense arrive dans les mois qui ont servi à construire le plan : la proposition du jour bouge…
    const propose = planPropose(bd, FIGE)!.cibles
    depense('2026-03-14', 1_500_000)
    expect(planPropose(bd, FIGE)!.cibles).not.toEqual(propose)
    // … le plan figé, lui, garde ses cibles.
    expect(suiviPlan(bd, JOUR)!.mois.map((m) => [m.mois, m.cibleCents])).toEqual(avant)
  })

  it('un mois de boni vise plus haut que ses voisins ; le boni n’entre dans la cible d’aucun autre mois', () => {
    for (const jour of [FIGE, JOUR]) {
      const { cibles, leviers } = figerPlan(bd, 'houssein', jour)
      const i = cibles.findIndex((m) => m.mois.endsWith('-01'))
      expect(cibles[i].ecart).toBeGreaterThan(cibles[i - 1].ecart)
      expect(cibles[i].ecart).toBeGreaterThan(cibles[i + 1].ecart)
      // Sans boni, la cible de janvier baisse du boni ; les autres mois ne bougent que des intérêts que le boni épargne
      // une fois versé aux dettes. Un mois ordinaire n'est jamais « sous la cible » à cause du boni.
      const b = construireBase(bd, jour)!
      const sans = serieMensuelle(b.base, { ...leviers, boni: 0 }, MOIS_DU_PLAN)
      const ecarts = cibles.map((m, k) => Math.round(m.ecart - sans[k].ecart))
      const janviers = ecarts.filter((_, k) => cibles[k].mois.endsWith('-01'))
      for (const e of janviers) expect(e).toBeGreaterThan(1000)
      const autres = ecarts.filter((_, k) => !cibles[k].mois.endsWith('-01'))
      // Exception : le mois où un prêt finit plus tôt grâce au boni (son paiement est libéré) ; un seul, et petit.
      const seuil = 0.05 * Math.min(...janviers)
      expect(autres.filter((e) => Math.abs(e) >= seuil).length).toBeLessThanOrEqual(1)
      for (const e of autres) expect(Math.abs(e)).toBeLessThan(2 * seuil)
    }
  })

  it('un mois incomplet n’est jamais comparé ; les mois clos et complets le sont, au flux de l’écran Flux', () => {
    figerPlan(bd, 'houssein', FIGE)
    const sv = suiviPlan(bd, JOUR)!
    const aout = sv.mois.find((m) => m.mois === MOIS_SANS_RELEVE_CARTE)!
    expect(aout.etat).toBe('incomplet')
    expect(aout.reelCents).toBeNull()
    expect(aout.manquants.join()).toMatch(/0002/)
    expect(sv.compares.map((m) => m.mois)).toEqual(['2026-06', '2026-07', '2026-09', '2026-10', '2026-11'])
    expect(sv.mois.find((m) => m.mois === '2026-12')!.etat).toBe('en-cours')
    expect(sv.mois.find((m) => m.mois === '2027-01')!.etat).toBe('a-venir')
    for (const m of sv.compares) expect(m.reelCents).toBe(fluxDe(m.mois))
    // L'écart cumulé ne compte que les mois comparés ; le réel cumulé suit le plan pendant le mois incomplet.
    const attendu = sv.compares.reduce((a, m) => a + m.reelCents! - m.cibleCents, 0)
    expect(sv.ecartCumuleCents).toBe(attendu)
    expect(sv.mois.at(-1)!.ecartCumuleCents).toBe(attendu)
    expect(sv.enAttente.map((m) => m.mois)).toEqual([MOIS_SANS_RELEVE_CARTE])
    const nov = sv.mois.find((m) => m.mois === '2026-11')!
    expect(nov.reelCumuleCents).toBe(nov.planCumuleCents + nov.ecartCumuleCents)
    expect(conclusionPlan(sv).titre).toMatch(/^Le plan (tient|prend du retard) : .* après 5 mois$/)
  })

  it('la somme des lignes du passage égale l’écart affiché, au cent près', () => {
    for (const jour of [FIGE, JOUR]) {
      const p = figerPlan(bd, 'houssein', jour).passage!
      const c = passageEnCents(p)
      expect(c.lignes.reduce((a, l) => a + l.cents, 0)).toBe(c.ecart)
      expect(c.flux + c.ecart).toBe(c.budgetAn)
      expect(Math.abs(c.ecart - Math.round((p.budgetAn - p.flux) * 100))).toBeLessThanOrEqual(1)
    }
  })

  it('le détecteur ne parle qu’au-delà de 1 000 $ de retard cumulé, deux mois comparés de suite', () => {
    figerPlan(bd, 'houssein', FIGE)
    const sv = suiviPlan(bd, JOUR)!
    // On place le plan juste au-dessus du réel : 600 $ de retard par mois comparé.
    const surReel = (retardCents: number) => {
      const p = lirePlan(bd)!
      const cibles = p.cibles.map((c) => {
        const m = sv.compares.find((x) => x.mois === c.mois)
        return m ? { ...c, ecart: (m.reelCents! + retardCents) / 100 } : c
      })
      bd.update(s.parametre).set({ valeur: { ...p, cibles } }).where(eq(s.parametre.cle, CLE_PLAN)).run()
    }
    surReel(60_000)
    // Juin −600 $, juillet −1 200 $ (premier mois au-delà), septembre −1 800 $ : deux de suite au-delà du seuil.
    const d = planDeRedressement(bd, '2026-10-06')
    expect(d).not.toBeNull()
    expect(d!.moisClos).toBe('2026-09')
    expect(d!.cumulEcartCents).toBe(-180_000)
    expect(d!.ecartCumule).toBe(-180_000)
    expect(d!.cibleMensuelleCents).toBe(SEUIL_RETARD_CENTS)
    expect(d!.figeLe).toBe(FIGE)
    expect(d!.mois.map((m) => m.mois)).toEqual(['2026-06', '2026-07', '2026-09'])
    // Fin juillet, un seul mois au-delà du seuil : rien.
    expect(planDeRedressement(bd, '2026-08-06')).toBeNull()
    // 400 $ de retard par mois : 1 200 $ seulement après septembre, un seul mois au-delà : rien.
    surReel(40_000)
    expect(planDeRedressement(bd, '2026-10-06')).toBeNull()
    expect(planDeRedressement(bd, '2026-11-06')).not.toBeNull()
    // En avance : jamais.
    surReel(-50_000)
    expect(planDeRedressement(bd, JOUR)).toBeNull()
  })

  it('le détecteur « plan » d’Aujourd’hui garde sa forme et lit le seuil', () => {
    figerPlan(bd, 'houssein', FIGE)
    const p = lirePlan(bd)!
    const sv = suiviPlan(bd, JOUR)!
    const cibles = p.cibles.map((c) => {
      const m = sv.compares.find((x) => x.mois === c.mois)
      return m ? { ...c, ecart: (m.reelCents! + 80_000) / 100 } : c
    })
    bd.update(s.parametre).set({ valeur: { ...p, cibles } }).where(eq(s.parametre.cle, CLE_PLAN)).run()
    const j = evaluer(bd, JOUR)
    expect(j.erreurs).toEqual([])
    const tous = [...j.affiches, ...j.horsDesCinq, ...j.sousLeSeuil]
    const plan = tous.find((e) => e.c.detecteur === 'plan')
    expect(plan?.c.cle).toBe('plan:2026-11')
    expect(plan?.c.montantCents).toBe(-400_000)
  })
})
