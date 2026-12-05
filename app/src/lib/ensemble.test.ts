import { beforeEach, describe, expect, it } from 'vitest'
import path from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { ouvrirBase, type BD } from './db'
import { semerBase } from './db/base'
import * as s from './db/schema'
import { ensemble, periode, soldeAu } from './ensemble'

// Tout est fictif : une paie, une épicerie et un loyer par mois, un prêt et un REER.
let bd: BD
beforeEach(() => {
  bd = ouvrirBase(':memory:').bd
  migrate(bd, { migrationsFolder: path.resolve(__dirname, '../../drizzle') })
  semerBase(bd)
  bd.insert(s.compte)
    .values([
      { id: 'cheques', institution: 'Banque Exemple', nom: 'Chèques', type: 'cheques' },
      { id: 'auto', institution: 'Prêteur Exemple', nom: 'Prêt auto', type: 'pret' },
      { id: 'reer', institution: 'Courtier Exemple', nom: 'REER', type: 'reer' },
    ])
    .run()
  const ops: (typeof s.operation.$inferInsert)[] = []
  for (let m = 1; m <= 13; m++) {
    const mois = `${2025 + Math.floor((m + 10) / 12)}-${String(((m + 10) % 12) + 1).padStart(2, '0')}`
    ops.push({ id: `paie${m}`, compteId: 'cheques', dateOperation: `${mois}-15`, montantCents: 500_000, descriptionMasquee: 'PAIE', nature: 'revenu', categorieId: 'paie' })
    ops.push({ id: `epi${m}`, compteId: 'cheques', dateOperation: `${mois}-16`, montantCents: -80_000, descriptionMasquee: 'EPICERIE', nature: 'depense', categorieId: 'epicerie' })
    ops.push({ id: `cap${m}`, compteId: 'cheques', dateOperation: `${mois}-17`, montantCents: -30_000, descriptionMasquee: 'PRET', nature: 'capital', categorieId: 'capital' })
  }
  bd.insert(s.operation).values(ops).run()
  bd.insert(s.solde).values([
    { compteId: 'auto', date: '2026-11-30', soldeCents: -1_000_000 },
    { compteId: 'reer', date: '2026-10-31', soldeCents: 2_500_000 },
    { compteId: 'reer', date: '2026-11-30', soldeCents: 2_600_000 },
  ]).run()
  bd.insert(s.dette).values({ compteId: 'auto', taux: 6 }).run()
})

describe('vue d’ensemble', () => {
  it('prend les 12 derniers mois complets, jamais le mois en cours', () => {
    expect(periode(bd, '2026-12-05')).toMatchObject({ debut: '2025-12', fin: '2026-11' })
    // Plus tard, le dernier mois des relevés (décembre) est complet : il entre.
    expect(periode(bd, '2027-03-01')).toMatchObject({ debut: '2026-01', fin: '2026-12' })
  })

  it('additionne revenus, dépenses et soldes selon les règles comptables', () => {
    const e = ensemble(bd, '2026-12-05')!
    expect(e.parMois).toHaveLength(12)
    expect(e.total).toMatchObject({ revenus: 6_000_000, depenses: 960_000, resultat: 5_040_000 })
    // Le capital remboursé n'est pas une dépense, mais il sort du compte chèques.
    expect(e.total.flux).toBe(12 * (500_000 - 80_000 - 30_000))
    expect(e.depenses.map((p) => p.id)).toEqual(['epicerie'])
    expect(e.dettes.map((d) => [d.compteId, d.cents, d.taux])).toEqual([['auto', -1_000_000, 6]])
    expect(e.avoirs.map((a) => [a.compteId, a.cents])).toEqual([['reer', 2_600_000]])
    expect(e.valeurNette).toEqual({ avoirs: 2_600_000, immobilier: 0, dettes: 1_000_000, nette: 1_600_000 })
  })

  it('explique l’écart entre résultat et flux, et le retrouve dans les soldes', () => {
    // Des intérêts prélevés dans le prêt lui-même : une dépense hors des comptes du flux.
    bd.insert(s.operation).values({ id: 'int-pret', compteId: 'auto', dateOperation: '2026-06-01', montantCents: -5_000, descriptionMasquee: 'INTERETS', nature: 'interets', categorieId: 'interets' }).run()
    bd.insert(s.solde).values([
      { compteId: 'cheques', date: '2025-11-30', soldeCents: 100_000 },
      { compteId: 'cheques', date: '2026-11-30', soldeCents: 100_000 + 12 * 390_000 },
    ]).run()
    const e = ensemble(bd, '2026-12-05')!
    expect(e.pont).toEqual([
      { cle: 'capital', cents: -360_000 },
      { cle: 'ailleurs', cents: 5_000 },
    ])
    expect(e.total.resultat + e.pont.reduce((x, l) => x + l.cents, 0)).toBe(e.total.flux)
    expect(e.variations).toEqual([expect.objectContaining({ compteId: 'cheques', avant: 100_000, apres: 100_000 + 12 * 390_000 })])
  })

  it('mesure chaque solde aux dates exactes, même quand le relevé se ferme le 25', () => {
    // Relevés fermés le 25 : sans ajustement, les opérations du 26 au 30 manqueraient.
    bd.insert(s.solde).values([
      { compteId: 'cheques', date: '2025-11-25', soldeCents: 100_000 },
      { compteId: 'cheques', date: '2026-11-25', soldeCents: 100_000 + 12 * 390_000 },
    ]).run()
    bd.insert(s.operation).values({ id: 'tard', compteId: 'cheques', dateOperation: '2026-11-28', montantCents: -7_000, descriptionMasquee: 'EPICERIE', nature: 'depense', categorieId: 'epicerie' }).run()
    expect(soldeAu(bd, 'cheques', '2026-11-30')).toBe(100_000 + 12 * 390_000 - 7_000)
    // Avant le premier relevé connu : on remonte depuis le suivant.
    expect(soldeAu(bd, 'cheques', '2025-11-20')).toBe(100_000)
    const e = ensemble(bd, '2026-12-05')!
    const v = e.variations[0]
    expect(v.apres! - v.avant!).toBe(e.total.flux)
  })

  it('reconnaît une carte payée à chaque paie et un compte couvert par la marge', () => {
    bd.insert(s.compte).values([
      { id: 'carte', institution: 'Banque Exemple', nom: 'Carte', type: 'carte' },
      { id: 'marge', institution: 'Banque Exemple', nom: 'Marge', type: 'marge' },
    ]).run()
    const ops: (typeof s.operation.$inferInsert)[] = []
    for (let i = 0; i < 24; i++) {
      const d = `2026-${String(1 + Math.floor(i / 2)).padStart(2, '0')}-${i % 2 ? '20' : '05'}`
      ops.push({ id: `pc${i}`, compteId: 'carte', dateOperation: d, montantCents: 50_000, descriptionMasquee: 'PAIEMENT RECU MERCI', nature: 'transfert', categorieId: 'paiement-carte' })
    }
    ops.push({ id: 'dec', compteId: 'cheques', dateOperation: '2026-03-03', montantCents: 2_000, descriptionMasquee: 'PROTEC. DECOUVERT', nature: 'transfert', categorieId: 'avance-marge' })
    bd.insert(s.operation).values(ops).run()
    bd.insert(s.solde).values([
      { compteId: 'carte', date: '2025-11-25', soldeCents: -10_000 },
      { compteId: 'cheques', date: '2025-11-25', soldeCents: 0 },
    ]).run()
    const e = ensemble(bd, '2026-12-05')!
    expect(e.variations.find((v) => v.compteId === 'carte')).toMatchObject({ paiements: 22 }) // les 2 de décembre 2026 sont hors période
    expect(e.variations.find((v) => v.compteId === 'cheques')).toMatchObject({ couvertures: 1 })
  })

  it('compte l’immobilier à sa dernière valeur', () => {
    bd.insert(s.bien).values({ id: 'chalet-test', nom: 'Chalet exemple' }).onConflictDoNothing().run()
    bd.insert(s.evaluation).values([
      { bienId: 'chalet-test', date: '2025-01-01', valeurCents: 40_000_000, source: 'estimation' },
      { bienId: 'chalet-test', date: '2026-06-01', valeurCents: 45_000_000, source: 'evaluation' },
    ]).run()
    const e = ensemble(bd, '2026-12-05')!
    expect(e.biens.find((b) => b.id === 'chalet-test')).toMatchObject({ cents: 45_000_000, source: 'evaluation' })
  })
})
