import { beforeEach, describe, expect, it } from 'vitest'
import path from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { ouvrirBase, type BD } from './db'
import { semerBase } from './db/base'
import * as s from './db/schema'
import { soldeSaisi } from './solde-saisi'

// Tout est fictif.
let bd: BD
beforeEach(() => {
  bd = ouvrirBase(':memory:').bd
  migrate(bd, { migrationsFolder: path.resolve(__dirname, '../../drizzle') })
  semerBase(bd)
  bd.insert(s.compte).values({ id: 'pret', institution: 'Prêteur Exemple', nom: 'Prêt toiture', type: 'pret' }).run()
})

describe('solde dû connu, entré à la main', () => {
  it('rien d’entré : null', () => {
    expect(soldeSaisi(bd, 'pret')).toBeNull()
  })

  it('remontre le dernier solde entré, 0 compris (prêt remboursé), et ignore ceux des relevés', () => {
    bd.insert(s.solde).values({ compteId: 'pret', date: '2026-10-01', soldeCents: -1_050_000 }).run()
    bd.insert(s.document).values({ id: 'd1', sha256: 'd1', nomOriginal: 'd1.pdf', taille: 1, genre: 'pdf', cheminArchive: 'a/d1', statut: 'publie', recuLe: '2026-11-30', periodeDebut: '2026-11-01', periodeFin: '2026-11-30' }).run()
    bd.insert(s.solde).values({ compteId: 'pret', date: '2026-11-30', soldeCents: -1_031_500, documentId: 'd1' }).run()
    expect(soldeSaisi(bd, 'pret')).toEqual({ duCents: 1_050_000, date: '2026-10-01' })
    bd.insert(s.solde).values({ compteId: 'pret', date: '2026-12-07', soldeCents: 0 }).run()
    expect(soldeSaisi(bd, 'pret')).toEqual({ duCents: 0, date: '2026-12-07' })
  })
})
