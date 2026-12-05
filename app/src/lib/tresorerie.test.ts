import { beforeEach, describe, expect, it } from 'vitest'
import path from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { ouvrirBase, type BD } from './db'
import { semerBase } from './db/base'
import * as s from './db/schema'
import { tresorerie } from './tresorerie'

// Tout est fictif : une paie aux deux semaines, une épicerie chaque semaine, un prêt mensuel, une marge.
let bd: BD
beforeEach(() => {
  bd = ouvrirBase(':memory:').bd
  migrate(bd, { migrationsFolder: path.resolve(__dirname, '../../drizzle') })
  semerBase(bd)
  bd.insert(s.compte).values([
    { id: 'cheques', institution: 'Banque Exemple', nom: 'Chèques', type: 'cheques' },
    { id: 'marge', institution: 'Banque Exemple', nom: 'Marge', type: 'marge' },
    { id: 'pret', institution: 'Prêteur Exemple', nom: 'Prêt auto', type: 'pret' },
  ]).run()
  bd.insert(s.dette).values([{ compteId: 'pret', taux: 5, paiementCents: 50_000, frequence: 'mensuel', motifPaiement: 'PRET AUTO' }]).run()
  const ops: (typeof s.operation.$inferInsert)[] = []
  let d = '2026-06-05'
  let n = 0
  while (d <= '2026-11-30') {
    ops.push({ id: `p${n++}`, compteId: 'cheques', dateOperation: d, montantCents: 200_000, descriptionMasquee: 'PAIE EMPLOYEUR', nature: 'revenu', categorieId: 'paie' })
    d = new Date(Date.parse(`${d}T12:00:00Z`) + 14 * 86_400_000).toISOString().slice(0, 10)
  }
  d = '2026-06-02'
  while (d <= '2026-11-30') {
    ops.push({ id: `e${n++}`, compteId: 'cheques', dateOperation: d, montantCents: -30_000, descriptionMasquee: 'EPICERIE', nature: 'depense', categorieId: 'epicerie' })
    d = new Date(Date.parse(`${d}T12:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10)
  }
  for (const m of ['2026-09', '2026-10', '2026-11']) ops.push({ id: `pa-${m}`, compteId: 'cheques', dateOperation: `${m}-10`, montantCents: -50_000, descriptionMasquee: 'PRET AUTO 123', nature: 'capital', categorieId: 'capital' })
  bd.insert(s.operation).values(ops).run()
  bd.insert(s.solde).values([{ compteId: 'marge', date: '2026-11-30', soldeCents: -1_000_000 }]).run()
})

describe('trésorerie 90 jours', () => {
  it('prévoit paies, paiements de prêt au bon jour et le rythme des dépenses, et en tire la marge', () => {
    const t = tresorerie(bd, 90, '2026-11-30')!
    expect(t.margeDepart).toBe(-1_000_000)
    expect(t.rythme).toBe(30_000)
    const paies = t.prevus.filter((p) => p.source === 'revenu')
    expect(paies.length).toBeGreaterThanOrEqual(6)
    expect(paies.every((p) => p.cents === 200_000)).toBe(true)
    const prets = t.prevus.filter((p) => p.source === 'pret')
    expect(prets.map((p) => p.date)).toEqual(['2026-12-10', '2027-01-10', '2027-02-10'])
    // 13 semaines : paies (+), prêt (−), épicerie (−) ; la marge suit.
    const net = t.prevus.reduce((a, p) => a + p.cents, 0) - t.rythme * t.semaines.length
    expect(t.semaines.at(-1)!.marge).toBe(-1_000_000 + net)
    expect(t.pointBas).not.toBeNull()
  })
})
