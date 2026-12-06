import { beforeEach, describe, expect, it } from 'vitest'
import path from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { ouvrirBase, type BD } from '../db'
import { semerBase } from '../db/base'
import * as s from '../db/schema'
import { paiementObserve } from './base'

// Tout est fictif : une hypothèque payée depuis la marge, sa ligne de capital appariée ; un prêt payé aux deux semaines.
let bd: BD
beforeEach(() => {
  bd = ouvrirBase(':memory:').bd
  migrate(bd, { migrationsFolder: path.resolve(__dirname, '../../../drizzle') })
  semerBase(bd)
  bd.insert(s.compte).values([
    { id: 'marge', institution: 'Banque Exemple', nom: 'Marge', type: 'marge' },
    { id: 'hyp', institution: 'Banque Exemple', nom: 'Hypothèque', type: 'hypotheque' },
    { id: 'cheques', institution: 'Banque Exemple', nom: 'Chèques', type: 'cheques' },
    { id: 'pret', institution: 'Prêteur Exemple', nom: 'Prêt', type: 'pret' },
  ]).run()
  const ops: (typeof s.operation.$inferInsert)[] = []
  for (const m of ['2026-08', '2026-09', '2026-10', '2026-11']) {
    ops.push({ id: `p-${m}`, compteId: 'marge', dateOperation: `${m}-03`, montantCents: -150_000, descriptionMasquee: 'PAIEMENT HYPOTHEQUE', statut: 'ventile' })
    ops.push({ id: `pc-${m}`, compteId: 'marge', parentId: `p-${m}`, dateOperation: `${m}-03`, montantCents: -90_000, descriptionMasquee: 'PAIEMENT HYPOTHEQUE (capital)', nature: 'capital', categorieId: 'capital', groupeTransfert: `g-${m}` })
    ops.push({ id: `pi-${m}`, compteId: 'marge', parentId: `p-${m}`, dateOperation: `${m}-03`, montantCents: -60_000, descriptionMasquee: 'PAIEMENT HYPOTHEQUE (intérêts)', nature: 'interets', categorieId: 'interets' })
    ops.push({ id: `c-${m}`, compteId: 'hyp', dateOperation: `${m}-03`, montantCents: 90_000, descriptionMasquee: 'VARIATION DE CAPITAL', nature: 'capital', categorieId: 'capital', groupeTransfert: `g-${m}` })
  }
  for (const [i, d] of ['2026-10-02', '2026-10-16', '2026-10-30', '2026-11-13', '2026-11-27'].entries())
    ops.push({ id: `pr-${i}`, compteId: 'cheques', dateOperation: d, montantCents: -40_000, descriptionMasquee: 'PRÊT EXEMPLE PMNT' })
  bd.insert(s.operation).values(ops).run()
})

describe('paiement d’une dette lu sur les relevés', () => {
  it('prend le paiement entier apparié à la ligne de capital', () => {
    expect(paiementObserve(bd, 'hyp', null, '2026-08-01')).toBe(150_000)
  })
  it('reconnaît un paiement par son texte, sans accents, et son rythme aux deux semaines', () => {
    expect(paiementObserve(bd, 'pret', 'pret exemple', '2026-08-01')).toBe(Math.round((40_000 * 26) / 12))
  })
  it('ne trouve rien sans capital ni texte', () => {
    expect(paiementObserve(bd, 'pret', null, '2026-08-01')).toBe(0)
  })
})
