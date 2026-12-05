import { beforeEach, describe, expect, it } from 'vitest'
import path from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { and, eq } from 'drizzle-orm'
import { ouvrirBase, type BD } from '../db'
import { semerBase } from '../db/base'
import * as s from '../db/schema'
import { revenusDepenses } from '../ledger/definitions'
import { defaireVentilation, ventilerPaiements } from './ventilation'

// Tout est fictif : deux hypothèques d'une marge tout-en-un, payées le même jour depuis le compte chèques.
let bd: BD
beforeEach(() => {
  bd = ouvrirBase(':memory:').bd
  migrate(bd, { migrationsFolder: path.resolve(__dirname, '../../../drizzle') })
  semerBase(bd)
  bd.insert(s.compte)
    .values([
      { id: 'cheques', institution: 'Banque Nationale', nom: 'Chèques', type: 'cheques', derniers4: '1111' },
      { id: 'hyp-a', institution: 'Banque Nationale', nom: 'Hypothèque A', type: 'hypotheque', derniers4: '2222' },
      { id: 'hyp-b', institution: 'Banque Nationale', nom: 'Hypothèque B', type: 'hypotheque', derniers4: '3333' },
    ])
    .run()
  let n = 0
  const op = (compteId: string, montantCents: number, descriptionMasquee: string, categorieId: string | null = null, dateOperation = '2026-03-13') =>
    bd.insert(s.operation).values({ id: `op${n++}`, compteId, dateOperation, montantCents, descriptionMasquee, categorieId, nature: categorieId === 'capital' ? 'capital' : 'depense' }).run()
  op('cheques', -100_000, 'VERS. PRET HYP.')
  op('cheques', -80_000, 'VERS. PRET HYP.')
  op('cheques', -150_000, 'VERS. PRET HYP.', null, '2026-03-02') // un autre prêt, sans relevé : reste entier
  op('hyp-a', 60_000, 'VARIATION DE CAPITAL', 'capital')
  op('hyp-b', 45_000, 'VARIATION DE CAPITAL', 'capital')
})

const actives = (compteId: string) =>
  bd.select().from(s.operation).where(and(eq(s.operation.compteId, compteId), eq(s.operation.statut, 'actif'))).all().map((o) => ({ ...o, typeCompte: 'cheques' }))

describe('capital et intérêts d’un paiement de prêt', () => {
  it('coupe chaque paiement d’après la ligne de capital de son relevé, le plus gros avec le plus gros', () => {
    expect(ventilerPaiements(bd)).toBe(2)
    const ch = actives('cheques')
    expect(ch.map((o) => [o.montantCents, o.categorieId]).sort()).toEqual([
      [-150_000, null],
      [-35_000, 'interets'],
      [-40_000, 'interets'],
      [-45_000, 'capital'],
      [-60_000, 'capital'],
    ].sort())
    // Les intérêts sont une dépense ; le capital n'en est pas une.
    expect(revenusDepenses(ch.filter((o) => o.parentId)).depenses).toBe(40_000 + 35_000)
    const capA = bd.select().from(s.operation).where(eq(s.operation.compteId, 'hyp-a')).get()!
    expect(ch.find((o) => o.montantCents === -60_000)!.groupeTransfert).toBe(capA.groupeTransfert)
    // Rien ne change à la somme du compte : le relevé balance toujours.
    expect(ch.reduce((t, o) => t + o.montantCents, 0)).toBe(-100_000 - 80_000 - 150_000)
    expect(ventilerPaiements(bd)).toBe(0) // une seule fois
  })

  it('laisse entier le paiement d’un autre prêt tombé le même jour', () => {
    // Un prêt sans relevé, payé chaque mois du même compte : son montant ne revient jamais avec une ligne de capital,
    // sauf ce mois-ci où il tombe le jour des hypothèques. Il est le plus gros, mais il ne prend pas leur capital.
    for (const [i, d] of ['2026-01-02', '2026-02-02', '2026-03-13', '2026-04-01'].entries())
      bd.insert(s.operation).values({ id: `autre${i}`, compteId: 'cheques', dateOperation: d, montantCents: -250_000, descriptionMasquee: 'VERS. PRET HYP.', nature: 'depense' }).run()
    expect(ventilerPaiements(bd)).toBe(2)
    const ch = actives('cheques')
    expect(ch.filter((o) => o.montantCents === -250_000)).toHaveLength(4)
    expect(ch.filter((o) => o.categorieId === 'interets').map((o) => o.montantCents).sort()).toEqual([-40_000, -35_000].sort())
  })

  it('remet le paiement entier quand la ligne de capital disparaît', () => {
    ventilerPaiements(bd)
    const capA = bd.select().from(s.operation).where(eq(s.operation.compteId, 'hyp-a')).get()!
    defaireVentilation(bd, capA.groupeTransfert!)
    const ch = actives('cheques')
    expect(ch.map((o) => o.montantCents)).toContain(-100_000)
    expect(ch.map((o) => o.montantCents)).not.toContain(-60_000)
    expect(bd.select().from(s.operation).where(eq(s.operation.compteId, 'hyp-a')).get()!.groupeTransfert).toBeNull()
  })
})
