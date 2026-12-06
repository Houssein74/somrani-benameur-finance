// Chantier C2 de la revue : chiffres mesurés. Tout est fictif.
import { beforeEach, describe, expect, it } from 'vitest'
import path from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { and, eq, lt, sql } from 'drizzle-orm'
import { ouvrirBase, type BD } from './db'
import { semerBase } from './db/base'
import * as s from './db/schema'
import { ensemble, lienOperations, mesure, periode, phraseFlux, totalDepenses } from './ensemble'
import { budgets, compteDeResultat, enregistrerBudget, fenetreAnnuelle, quinzaine, reconciliation, revenusAttendus, seuilVerification } from './analyses'
import { reponseFlux, reponseReconciliation } from './reponses'
import { chercher } from './transactions'
import { montant } from './format'

let bd: BD
const MOIS = Array.from({ length: 12 }, (_, i) => `${2025 + Math.floor((i + 11) / 12)}-${String(((i + 11) % 12) + 1).padStart(2, '0')}`) // 2025-12 … 2026-11
const fin = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10)

/** Un relevé publié pour un compte et un mois : c'est ce qui fait la couverture. */
function releve(compteId: string, m: string, soldeCents: number) {
  const id = `doc-${compteId}-${m}`
  bd.insert(s.document).values({ id, sha256: id, nomOriginal: `${id}.pdf`, taille: 1, genre: 'pdf', cheminArchive: id, statut: 'publie', recuLe: `${m}-28`, periodeDebut: `${m}-01`, periodeFin: fin(m) } as typeof s.document.$inferInsert).run()
  bd.insert(s.solde).values({ compteId, date: fin(m), soldeCents, documentId: id }).run()
}

beforeEach(() => {
  bd = ouvrirBase(':memory:').bd
  migrate(bd, { migrationsFolder: path.resolve(__dirname, '../../drizzle') })
  semerBase(bd)
  bd.insert(s.compte)
    .values([
      { id: 'cheques', institution: 'Banque Exemple', nom: 'Chèques', type: 'cheques' },
      { id: 'carte', institution: 'Banque Exemple', nom: 'Visa', type: 'carte', derniers4: '0002' },
      { id: 'hypo', institution: 'Banque Exemple', nom: 'Hypothèque du duplex', type: 'hypotheque', bienId: 'duplex' },
    ])
    .run()
  bd.update(s.bien).set({ proRataLocatif: 3333 }).where(eq(s.bien.id, 'duplex')).run()
  const ops: (typeof s.operation.$inferInsert)[] = []
  let solde = 0
  for (const m of MOIS) {
    ops.push({ id: `paie-${m}`, compteId: 'cheques', dateOperation: `${m}-05`, montantCents: 500_000, descriptionMasquee: 'PAIE', nature: 'revenu', categorieId: 'paie' })
    ops.push({ id: `epi-${m}`, compteId: 'carte', dateOperation: `${m}-12`, montantCents: -100_000, descriptionMasquee: 'EPICERIE', nature: 'depense', categorieId: 'epicerie' })
    ops.push({ id: `pc-${m}`, compteId: 'cheques', dateOperation: `${m}-20`, montantCents: -100_000, descriptionMasquee: 'PAIEMENT CARTE', nature: 'transfert', categorieId: 'paiement-carte', groupeTransfert: `pc-${m}` })
    ops.push({ id: `pcr-${m}`, compteId: 'carte', dateOperation: `${m}-20`, montantCents: 100_000, descriptionMasquee: 'PAIEMENT RECU', nature: 'transfert', categorieId: 'paiement-carte', groupeTransfert: `pc-${m}` })
    ops.push({ id: `hydro-${m}`, compteId: 'cheques', dateOperation: `${m}-22`, montantCents: -15_000, descriptionMasquee: 'HYDRO-QUEBEC', nature: 'depense', categorieId: 'maison', bienId: 'duplex' })
    ops.push({ id: `taxes-${m}`, compteId: 'cheques', dateOperation: `${m}-25`, montantCents: -30_000, descriptionMasquee: 'TAXES MUNICIPALES', nature: 'depense', categorieId: 'maison', bienId: 'duplex' })
    ops.push({ id: `int-${m}`, compteId: 'cheques', dateOperation: `${m}-02`, montantCents: -60_000, descriptionMasquee: 'HYPOTHEQUE INTERETS', nature: 'interets', categorieId: 'interets', bienId: 'duplex' })
    solde += 500_000 - 100_000 - 15_000 - 30_000 - 60_000
    // Les relevés : la carte n'a pas le sien en août 2026 ; aucun relevé en décembre 2025.
    if (m !== '2025-12') releve('cheques', m, solde)
    // Un solde de carte jamais nul (une carte à zéro sans relevé compte comme reçue).
    if (m !== '2025-12' && m !== '2026-08') releve('carte', m, m >= '2026-03' ? 3_600 : -1_000)
  }
  ops.push({ id: 'retour', compteId: 'carte', dateOperation: '2026-03-15', montantCents: 4_600, descriptionMasquee: 'RETOUR EPICERIE', nature: 'remboursement', categorieId: 'epicerie' })
  bd.insert(s.operation).values(ops).run()
})

describe('C2 : couverture des relevés', () => {
  it('divise par les mois mesurés, jamais par 12, et signale le relevé manquant', () => {
    const e = ensemble(bd, '2026-12-06')!
    // Décembre 2025 a des opérations, mais aucun relevé : mesuré, et signalé.
    expect(e.mesure.moisMesures).toBe(12)
    expect(e.mesure.incomplets).toEqual(['2025-12', '2026-08'])
    expect(e.mesure.resume?.phrase).toContain('2 relevés') // « il manque 2 relevés, dans 2 mois »
    expect(e.parMois.find((m) => m.mois === '2026-08')!.etat).toBe('incomplet')
    // C8 : une seule définition des mois mesurés, celle de periode().
    expect(periode(bd, '2026-12-06')!.moisMesures).toBe(e.mesure.moisMesures)
  })

  it('écrit « en 9 mois » quand trois mois n’ont aucun relevé ni opération', () => {
    bd.delete(s.operation).where(lt(s.operation.dateOperation, '2026-03-01')).run()
    bd.delete(s.solde).where(lt(s.solde.date, '2026-03-01')).run()
    bd.delete(s.document).where(lt(s.document.periodeFin, '2026-03-01')).run()
    const e = ensemble(bd, '2026-12-06')!
    expect(e.mesure.vides).toEqual(['2025-12', '2026-01', '2026-02'])
    expect(e.mesure.moisMesures).toBe(9)
    expect(periode(bd, '2026-12-06')!.moisMesures).toBe(9)
    expect(reponseFlux(bd)!.titre).toMatch(/^En 9 mois, /)
    expect(e.parMois.find((m) => m.mois === '2026-01')!.etat).toBe('vide')
  })

  it('sans aucun relevé, la couverture est inconnue : pas de mention, chaque mois avec des opérations compte', () => {
    const m = mesure({ mois: ['2026-01', '2026-02'], couverture: [{ mois: '2026-01', etat: 'vide', manquants: [] }, { mois: '2026-02', etat: 'vide', manquants: [] }] }, ['2026-02'])
    expect(m).toMatchObject({ resume: null, moisMesures: 1, vides: ['2026-01'] })
  })
})

describe('C2 : un seul chiffre vedette, un seul calcul', () => {
  it('dit le flux en une phrase annuelle, la même partout', () => {
    expect(phraseFlux(-3_240_000, { duree: '12 mois' }, montant)).toBe(`En 12 mois, vous avez dépensé ${montant(3_240_000)} de plus que vos revenus`)
    expect(phraseFlux(150_000, { duree: '9 mois' }, montant)).toMatch(/^En 9 mois, vous avez dépensé .* de moins que vos revenus$/)
    const e = ensemble(bd, '2026-12-06')!
    expect(reponseFlux(bd)!.titre).toBe(phraseFlux(e.total.flux, e.mesure, montant))
  })

  it('totalDepenses est le total de Vue d’ensemble, remboursements déduits, intérêts compris', () => {
    const e = ensemble(bd, '2026-12-06')!
    expect(totalDepenses(bd, e.periode)).toBe(e.total.depenses)
    expect(e.total.depenses).toBe(12 * (100_000 + 15_000 + 30_000 + 60_000) - 4_600)
  })

  it('Transactions : revenus et dépenses selon les règles, les virements entre comptes à part', () => {
    const r = chercher(bd, { du: '2025-12', au: '2026-11' })
    const e = ensemble(bd, '2026-12-06')!
    expect(r.totaux.revenus).toBe(e.total.revenus)
    expect(r.totaux.depenses).toBe(e.total.depenses)
    expect(r.totaux.autres).toEqual({ entrees: 12 * 100_000, sorties: 12 * 100_000, n: 24 })
  })

  it('le filtre de bien trouve aussi les opérations portées par le compte du bien', () => {
    bd.insert(s.operation).values({ id: 'cap', compteId: 'hypo', dateOperation: '2026-05-02', montantCents: 50_000, descriptionMasquee: 'CAPITAL', nature: 'capital', categorieId: 'capital' }).run()
    expect(chercher(bd, { bien: 'duplex', nature: 'capital' }).n).toBe(1)
    expect(lienOperations({ du: '2025-12', au: '2026-11', categorie: 'sans-categorie', bien: 'duplex' })).toBe('/transactions?du=2025-12&au=2026-11&categorie=aucune&bien=duplex')
  })
})

describe('C2 : vérification des chiffres', () => {
  it('le seuil est le plus grand de 500 $ et de 0,2 % des sorties', () => {
    expect(seuilVerification(25_000_000)).toBe(50_000)
    expect(seuilVerification(100_000_000)).toBe(200_000)
    // Un écart de 3 000 $ sur 250 000 $ de sorties ne « tient » plus.
    expect(300_000 > seuilVerification(25_000_000)).toBe(true)
  })

  it('un écart de 3 000 $ dans les soldes fait tomber le verdict, avec l’écart de chaque contrôle', () => {
    bd.update(s.solde).set({ soldeCents: sql`${s.solde.soldeCents} - 300000` }).where(and(eq(s.solde.compteId, 'cheques'), eq(s.solde.date, '2026-11-30'))).run()
    bd.insert(s.solde).values({ compteId: 'cheques', date: '2025-11-30', soldeCents: 0 }).run()
    bd.insert(s.solde).values({ compteId: 'carte', date: '2025-11-30', soldeCents: -1_000 }).run()
    const r = reconciliation(bd, '2026-12-06')!
    expect(r.verification.flux.ecart).toBe(300_000)
    expect(r.verification.flux.tient).toBe(false)
    expect(r.verification.tient).toBe(false)
    expect(reponseReconciliation(bd)!.titre).toContain('reste à expliquer')
  })
})

describe('C2 : budgets annuels par année civile', () => {
  it('un budget fixé il y a 10 jours n’est jamais dépassé par des dépenses d’avant, et son enveloppe est au prorata', () => {
    bd.insert(s.operation).values({ id: 'voyage-avant', compteId: 'carte', dateOperation: '2026-05-20', montantCents: -500_000, descriptionMasquee: 'AVION', nature: 'depense', categorieId: 'voyages' }).run()
    enregistrerBudget(bd, { categorieId: 'voyages', periode: 'an', montantCents: 240_000 }, 'houssein', '2026-06-01')
    const l = budgets(bd, '2026-06-11')!.lignes.find((x) => x.categorieId === 'voyages')!
    expect(fenetreAnnuelle('2026-06-01', '2026-06-11')).toMatchObject({ debut: '2026-06-01', fin: '2026-12-31' })
    expect(l).toMatchObject({ depense: 0, depenseDepuis: 0, depasse: false, enveloppePeriode: Math.round((240_000 * 214) / 365) })
    expect(l.projeteAn).toBeUndefined()
  })

  it('après 30 jours, le rythme annualisé ; l’année suivante, l’enveloppe entière de janvier à décembre', () => {
    enregistrerBudget(bd, { categorieId: 'voyages', periode: 'an', montantCents: 240_000 }, 'houssein', '2026-06-01')
    bd.insert(s.operation).values({ id: 'voyage', compteId: 'carte', dateOperation: '2026-07-10', montantCents: -61_000, descriptionMasquee: 'HOTEL', nature: 'depense', categorieId: 'voyages' }).run()
    const l = budgets(bd, '2026-07-20')!.lignes.find((x) => x.categorieId === 'voyages')!
    // Les opérations connues vont jusqu'au 20 juillet : 50 jours depuis le 1er juin.
    expect(l).toMatchObject({ depenseDepuis: 61_000, au: '2026-07-20', projeteAn: Math.round((61_000 / 50) * 365) })
    expect(fenetreAnnuelle('2026-06-01', '2027-02-01')).toMatchObject({ debut: '2027-01-01', fin: '2027-12-31', part: 1 })
  })
})

describe('C2 : finitions', () => {
  it('une paie du 1er et du 15 est « deux fois par mois », pas aux deux semaines', () => {
    expect(quinzaine(['2026-09-01', '2026-09-15', '2026-10-01', '2026-10-15', '2026-10-30', '2026-11-14'])).toBe('2026-12-01')
    expect(quinzaine(['2026-09-04', '2026-09-18', '2026-10-02', '2026-10-16', '2026-10-30', '2026-11-13'])).toBeNull()
    const ops = ['2026-08-01', '2026-08-14', '2026-09-01', '2026-09-15', '2026-10-01', '2026-10-15', '2026-10-30', '2026-11-14'].map((d, i) => ({
      id: `uni-${i}`, compteId: 'cheques', dateOperation: d, montantCents: 130_000, descriptionMasquee: 'PAIE UNIVERSITE', nature: 'revenu' as const, categorieId: 'paie',
    }))
    bd.insert(s.operation).values(ops).run()
    const a = revenusAttendus(bd, '2026-11-20').find((x) => x.nom === 'PAIE UNIVERSITE')!
    expect(a).toMatchObject({ frequence: 'deux fois par mois', prochain: '2026-12-01' })
  })

  it('l’électricité des étages de la famille sort du compte de résultat du duplex', () => {
    const c = compteDeResultat(bd, 'duplex', '2026-12-06')!
    expect(c.hors).toEqual([expect.objectContaining({ cle: 'hors-electricite', cents: 12 * 15_000, n: 12 })])
    // Taxes et intérêts, au tiers ; l'électricité n'y est pas.
    expect(c.totalDepenses).toBe(Math.round(12 * 30_000 * 0.3333) + Math.round(12 * 60_000 * 0.3333))
    expect(c.depenses.every((d) => d.lien?.startsWith('/transactions?du=2025-12&au=2026-11&bien=duplex'))).toBe(true)
  })
})
