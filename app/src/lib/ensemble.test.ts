import { beforeEach, describe, expect, it } from 'vitest'
import path from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { ouvrirBase, type BD } from './db'
import { semerBase } from './db/base'
import * as s from './db/schema'
import { ensemble, periode } from './ensemble'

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
