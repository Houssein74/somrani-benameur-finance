import { beforeEach, describe, expect, it } from 'vitest'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { ouvrirBase, type BD } from '../db'
import { semerBase } from '../db/base'
import * as s from '../db/schema'
import { aujourdhui, enJeu, evaluer, ignorerGenre, marquerFait, ouverts, reglagesDetecteurs, sensDe } from './moteur'
import { enveloppeAnnuelle } from './detecteurs'
import { budgets, type LigneBudget } from '../analyses'
import { planDeRedressement } from './sources-plan'

// Une famille fictive : paie aux deux semaines, épicerie, une carte, une marge qui monte, une hypothèque qui se renouvelle.
let bd: BD
const JOUR = '2026-12-05'
const plus = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

beforeEach(() => {
  bd = ouvrirBase(':memory:').bd
  migrate(bd, { migrationsFolder: path.resolve(__dirname, '../../../drizzle') })
  semerBase(bd)
  bd.insert(s.compte)
    .values([
      { id: 'cheques', institution: 'Banque Exemple', nom: 'Chèques', type: 'cheques' },
      { id: 'carte', institution: 'Banque Exemple', nom: 'Carte', type: 'carte' },
      { id: 'marge', institution: 'Banque Exemple', nom: 'Marge', type: 'marge' },
      { id: 'hypo', institution: 'Banque Exemple', nom: 'Hypothèque A', type: 'hypotheque' },
      { id: 'pret', institution: 'Prêteur Exemple', nom: 'Prêt toiture', type: 'pret' },
    ])
    .run()
  bd.insert(s.dette)
    .values([
      { compteId: 'marge', taux: 4, limiteCents: 50_000_000 },
      { compteId: 'hypo', taux: 3.5, finTerme: '2026-12-18' },
      { compteId: 'pret', taux: 14 },
    ])
    .run()
  bd.insert(s.marchand)
    .values([
      { id: 'epicier', nom: 'Épicerie Exemple', cleNormalisee: 'EPICERIE EXEMPLE', categorieDefaut: 'epicerie' },
      { id: 'video', nom: 'Netflix', cleNormalisee: 'NETFLIX', categorieDefaut: 'loisirs' },
      { id: 'video2', nom: 'Disney Plus', cleNormalisee: 'DISNEY', categorieDefaut: 'loisirs' },
      { id: 'meubles', nom: 'Meubles Neufs', cleNormalisee: 'MEUBLES NEUFS', categorieDefaut: 'magasinage' },
    ])
    .run()
  const ops: (typeof s.operation.$inferInsert)[] = []
  let n = 0
  for (let d = '2025-12-05'; d <= '2026-11-30'; d = plus(d, 14)) ops.push({ id: `paie${n++}`, compteId: 'cheques', dateOperation: d, montantCents: 300_000, descriptionMasquee: 'PAIE EXEMPLE', nature: 'revenu', categorieId: 'paie' })
  for (let i = 0; i < 12; i++) {
    const m = new Date(Date.UTC(2025, 11 + i, 1)).toISOString().slice(0, 7)
    ops.push({ id: `epi-${m}`, compteId: 'carte', dateOperation: `${m}-12`, montantCents: m === '2026-11' ? -200_000 : -90_000, descriptionMasquee: 'EPICERIE EXEMPLE', marchandId: 'epicier', nature: 'depense', categorieId: 'epicerie' })
    ops.push({ id: `nf-${m}`, compteId: 'carte', dateOperation: `${m}-03`, montantCents: m >= '2026-10' ? -2_299 : -1_999, descriptionMasquee: 'NETFLIX', marchandId: 'video', nature: 'depense', categorieId: 'loisirs' })
    ops.push({ id: `dp-${m}`, compteId: 'carte', dateOperation: `${m}-04`, montantCents: -1_499, descriptionMasquee: 'DISNEY', marchandId: 'video2', nature: 'depense', categorieId: 'loisirs' })
  }
  ops.push({ id: 'meuble', compteId: 'carte', dateOperation: '2026-11-20', montantCents: -120_000, descriptionMasquee: 'MEUBLES NEUFS', marchandId: 'meubles', nature: 'depense', categorieId: 'magasinage' })
  bd.insert(s.operation).values(ops).run()
  // La marge monte de 3 000 $ par mois.
  const soldes: (typeof s.solde.$inferInsert)[] = []
  for (let i = 0; i <= 12; i++) soldes.push({ compteId: 'marge', date: new Date(Date.UTC(2025, 11 + i, 0)).toISOString().slice(0, 10), soldeCents: -10_000_000 - i * 300_000 })
  soldes.push({ compteId: 'hypo', date: '2026-11-30', soldeCents: -40_000_000 })
  soldes.push({ compteId: 'pret', date: '2026-11-30', soldeCents: -1_000_000 })
  bd.insert(s.solde).values(soldes).run()
  bd.insert(s.budget).values({ categorieId: 'epicerie', periode: 'mois', montantCents: 100_000, depuis: '2026-11-29' }).run()
  bd.insert(s.rappel).values({ id: 'r1', titre: 'Cotisation REEE', date: '2026-12-31', montantCents: 50_000, creeLe: JOUR }).run()
})

const ids = (j: ReturnType<typeof evaluer>) => [...j.affiches, ...j.horsDesCinq, ...j.sousLeSeuil].map((e) => e.c.detecteur)

describe('Aujourd’hui sur une famille fictive', () => {
  it('trouve le renouvellement, le budget dépassé, la marge, la hausse de prix, le nouveau marchand, le doublon et la dette chère', () => {
    const j = evaluer(bd, JOUR)
    expect(j.erreurs).toEqual([])
    const tous = ids(j)
    for (const d of ['echeance', 'budget_mois_clos', 'trajectoire_marge', 'hausse_prix', 'nouveau_marchand', 'recommandation']) expect(tous).toContain(d)
    expect(j.affiches.length).toBeLessThanOrEqual(5)
    expect(j.affiches[0].c.cle).toContain('renouvellement:hypo')
    const budget = j.affiches.find((e) => e.c.detecteur === 'budget_mois_clos')!
    expect(budget.note.score).toBeGreaterThanOrEqual(0.3)
    expect(budget.c.titre).toContain('novembre')
    const doublon = [...j.affiches, ...j.horsDesCinq, ...j.sousLeSeuil].find((e) => e.c.cle.startsWith('doublon:'))
    expect(doublon?.c.titre).toContain('Netflix')
  })

  it('le rappel REEE est une échéance qui reste jusqu’à « C’est fait »', () => {
    const j = aujourdhui(bd, JOUR)
    const r = [...j.affiches, ...j.horsDesCinq, ...j.sousLeSeuil].find((e) => e.c.cle === 'rappel:r1')!
    expect(r.c.genre).toBe('echeance')
    marquerFait(bd, r.id, 'houssein', JOUR)
    expect(bd.select().from(s.rappel).where(eq(s.rappel.id, 'r1')).get()!.faitLe).toBe(JOUR)
    const k = aujourdhui(bd, plus(JOUR, 1))
    expect([...k.affiches, ...k.horsDesCinq, ...k.sousLeSeuil].some((e) => e.c.cle === 'rappel:r1')).toBe(false)
  })

  it('compte un affichage par jour : recharger ne fait pas vieillir, le lendemain la nouveauté tombe à 0,5', () => {
    aujourdhui(bd, JOUR)
    const a = aujourdhui(bd, JOUR)
    const marge = a.affiches.find((e) => e.c.detecteur === 'trajectoire_marge')
    expect(marge?.note.nouveaute).toBe(1)
    const b = aujourdhui(bd, plus(JOUR, 1))
    const marge2 = [...b.affiches, ...b.horsDesCinq, ...b.sousLeSeuil].find((e) => e.c.detecteur === 'trajectoire_marge')!
    expect(marge2.note.nouveaute).toBe(0.5)
    // L'échéance, elle, garde 1,0.
    expect(b.affiches[0].note.nouveaute).toBe(1)
  })

  it('« Ne plus me montrer ce genre de chose » écarte l’élément, divise le poids par 2 et relève le seuil de 50 %', () => {
    const j = aujourdhui(bd, JOUR)
    const h = [...j.affiches, ...j.horsDesCinq, ...j.sousLeSeuil].find((e) => e.c.detecteur === 'hausse_prix')!
    ignorerGenre(bd, h.id, 'houssein', JOUR)
    const r = reglagesDetecteurs(bd).get('hausse_prix')!
    expect(r.poids).toBe(0.5)
    expect(r.multiplicateurSeuil).toBe(1.5)
    const k = evaluer(bd, JOUR)
    expect([...k.affiches, ...k.horsDesCinq, ...k.sousLeSeuil].some((e) => e.id === h.id)).toBe(false)
  })

  it('ce qui n’est plus trouvé est résolu', () => {
    aujourdhui(bd, JOUR)
    bd.update(s.dette).set({ finTerme: '2031-12-18' }).where(eq(s.dette.compteId, 'hypo')).run()
    aujourdhui(bd, plus(JOUR, 1))
    const d = bd.select().from(s.detection).all().find((x) => x.cle.startsWith('renouvellement:hypo'))!
    expect(d.statut).toBe('resolu')
  })

  it('le plan attend un mois clos après le premier budget et ne casse rien sans projection', () => {
    expect(planDeRedressement(bd, JOUR)).toBeNull() // budget fixé le 29 novembre : décembre n'est pas clos
    bd.update(s.budget).set({ depuis: '2026-09-15' }).run()
    const p = planDeRedressement(bd, JOUR)
    // Sans hypothèses (âges, rentes), le simulateur ne projette pas : pas de cible, le détecteur se tait.
    if (p) {
      expect(p.moisClos).toBe('2026-11')
      expect(Number.isFinite(p.cibleCents)).toBe(true)
      expect(p.cibleMensuelleCents).toBeGreaterThanOrEqual(50_000)
    }
    expect(evaluer(bd, JOUR).erreurs).toEqual([])
  })
})

describe('Revue du 6 décembre (C4)', () => {
  it('« en jeu » : un seul calcul, les sommes à payer ne sont jamais additionnées à ce qu’on peut gagner', () => {
    const j = evaluer(bd, JOUR)
    const tous = ouverts(j)
    const ej = enJeu(tous)
    // Le rappel REEE (500 $ à payer) et le renouvellement ne sont pas des économies.
    const rappel = tous.find((e) => e.c.cle === 'rappel:r1')!
    expect(sensDe(rappel.c)).toBe('payer')
    expect(sensDe(tous.find((e) => e.c.cle.startsWith('renouvellement:'))!.c)).toBe('regler')
    expect(ej.aPayer).toBe(50_000)
    const gagner = tous.filter((e) => sensDe(e.c) === 'gagner').reduce((t, e) => t + Math.abs(e.c.effetAnCents ?? 0), 0)
    expect(ej.aGagner).toBe(gagner)
    expect(ej.aGagner).toBeGreaterThan(0)
    // L'accueil et Insights lisent le même jour : même total, quel que soit le nombre d'éléments affichés.
    const k = evaluer(bd, JOUR, { reglages: { scoreMin: 0.15, max: 2, notifUrgence: 1, redaction: false } })
    expect(enJeu(ouverts(k))).toEqual(ej)
  })

  it('une hypothèque sans fin de terme (taux variable) ne donne jamais de renouvellement', () => {
    bd.update(s.dette).set({ finTerme: null, typeTaux: 'variable' }).where(eq(s.dette.compteId, 'hypo')).run()
    for (const jour of [JOUR, '2026-12-18', '2027-03-01', '2027-12-31']) {
      const j = evaluer(bd, jour)
      expect(ouverts(j).some((e) => e.c.cle.startsWith('renouvellement:'))).toBe(false)
    }
  })

  it('une enveloppe annuelle fixée il y a 10 jours n’est pas « dépassée » par des dépenses d’avant', () => {
    bd.insert(s.operation)
      .values([
        { id: 'voyage-1', compteId: 'carte', dateOperation: '2026-03-10', montantCents: -900_000, descriptionMasquee: 'VOYAGE', nature: 'depense', categorieId: 'voyages' },
        { id: 'voyage-2', compteId: 'carte', dateOperation: '2026-07-10', montantCents: -800_000, descriptionMasquee: 'VOYAGE', nature: 'depense', categorieId: 'voyages' },
      ])
      .run()
    bd.insert(s.budget).values({ categorieId: 'voyages', periode: 'an', montantCents: 1_000_000, depuis: '2026-11-25' }).run()
    const j = evaluer(bd, JOUR)
    expect(ouverts(j).some((e) => e.c.detecteur === 'rythme_budget' && e.c.cle.startsWith('enveloppe'))).toBe(false)
  })

  it('l’enveloppe annuelle se lit dans les champs de budgets(), sinon le détecteur se tait', () => {
    const base: LigneBudget = { categorieId: 'voyages', nom: 'Voyages', periode: 'an', montant: 2_400_000, depense: 3_000_000, libelle: '' }
    expect(enveloppeAnnuelle(bd, base, JOUR)).toBeNull()
    const avec = { ...base, depenseDepuis: 300_000, enveloppePeriode: 230_000, projeteAn: 2_800_000, debutPeriode: '2026-11-25' }
    expect(enveloppeAnnuelle(bd, avec, JOUR)).toEqual({ debut: '2026-11-25', jours: 10, depense: 300_000, enveloppe: 230_000, projete: 2_800_000 })
    // Sans debutPeriode : max(1er janvier, date du budget).
    bd.insert(s.budget).values({ categorieId: 'voyages', periode: 'an', montantCents: 2_400_000, depuis: '2026-06-01' }).run()
    const { debutPeriode: _, ...sansDebut } = avec
    expect(enveloppeAnnuelle(bd, sansDebut, JOUR)?.debut).toBe('2026-06-01')
    expect(enveloppeAnnuelle(bd, sansDebut, '2027-03-02')?.debut).toBe('2027-01-01')
  })

  it('avec les champs de budgets() : alerte si l’enveloppe de la période est dépassée, rien sur les 12 derniers mois', () => {
    bd.insert(s.budget).values({ categorieId: 'voyages', periode: 'an', montantCents: 1_200_000, depuis: '2026-10-01' }).run()
    bd.insert(s.operation)
      .values([
        { id: 'voyage-avant', compteId: 'carte', dateOperation: '2026-05-10', montantCents: -2_000_000, descriptionMasquee: 'VOYAGE', nature: 'depense', categorieId: 'voyages' },
        { id: 'voyage-apres', compteId: 'carte', dateOperation: '2026-11-10', montantCents: -500_000, descriptionMasquee: 'VOYAGE', nature: 'depense', categorieId: 'voyages' },
      ])
      .run()
    const l = budgets(bd, JOUR)!.lignes.find((x) => x.categorieId === 'voyages') as LigneBudget & { depenseDepuis?: number; enveloppePeriode?: number }
    const cands = ouverts(evaluer(bd, JOUR)).filter((e) => e.c.detecteur === 'rythme_budget' && e.c.cle.startsWith('enveloppe'))
    if (l.depenseDepuis === undefined) {
      // Avant les champs annuels de budgets() (C2) : le détecteur se tait.
      expect(cands).toEqual([])
    } else {
      // 5 000 $ depuis le 1er octobre, pour une enveloppe au prorata d'environ 3 000 $ : dépassée, sans compter mai.
      expect(l.depenseDepuis).toBe(500_000)
      expect(cands).toHaveLength(1)
      expect(cands[0].c.montantCents).toBe(500_000 - l.enveloppePeriode!)
    }
  })
})
