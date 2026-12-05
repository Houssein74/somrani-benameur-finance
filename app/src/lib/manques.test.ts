import { beforeEach, describe, expect, it } from 'vitest'
import path from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { ouvrirBase, type BD } from './db'
import { semerBase } from './db/base'
import * as s from './db/schema'
import { relevesManquants } from './manques'

// Tout est fictif.
let bd: BD
let n = 0
beforeEach(() => {
  bd = ouvrirBase(':memory:').bd
  migrate(bd, { migrationsFolder: path.resolve(__dirname, '../../drizzle') })
  semerBase(bd)
  n = 0
})
function compte(id: string, type: (typeof s.TYPES_COMPTE)[number]) {
  bd.insert(s.compte).values({ id, institution: 'Banque Exemple', nom: id, type }).run()
}
function releve(compteId: string, debut: string, fin: string, soldeCents = 10_000) {
  const id = `d${++n}`
  bd.insert(s.document).values({ id, sha256: id, nomOriginal: `${id}.pdf`, taille: 1, genre: 'pdf', cheminArchive: `a/${id}`, statut: 'publie', recuLe: fin, periodeDebut: debut, periodeFin: fin }).run()
  bd.insert(s.solde).values({ compteId, date: fin, soldeCents, documentId: id }).run()
}
const resume = () => relevesManquants(bd, '2026-12-05').map((m) => `${m.compteId} ${m.type} ${m.du ?? ''} ${m.au ?? m.attenduLe ?? ''}`.trim())

describe('ce qui manque', () => {
  it('attend un relevé chaque mois d’un compte chèques, et voit un mois sauté', () => {
    compte('cheques', 'cheques')
    releve('cheques', '2026-08-26', '2026-09-25')
    releve('cheques', '2026-10-26', '2026-11-25')
    expect(resume()).toEqual(['cheques trou 2026-09-26 2026-10-25'])
  })

  it('un placement relevé à une date, chaque mois ou chaque trimestre, ne manque de rien', () => {
    compte('reer', 'reer')
    for (const d of ['2025-11-30', '2025-12-31', '2026-01-31', '2026-03-31', '2026-06-30', '2026-09-30']) releve('reer', d, d)
    expect(resume()).toEqual([])
  })

  it('un prêt relevé une fois par an, ou suivi à la main, n’attend rien de plus', () => {
    compte('hypo', 'hypotheque')
    releve('hypo', '2025-01-01', '2025-12-31')
    releve('hypo', '2026-12-04', '2026-12-04')
    compte('toiture', 'pret')
    bd.insert(s.solde).values({ compteId: 'toiture', date: '2026-11-18', soldeCents: -1_000_000 }).run()
    expect(resume()).toEqual([])
  })

  it('une carte à zéro n’a pas de relevé tant qu’elle ne sert pas', () => {
    compte('visa', 'carte')
    releve('visa', '2026-04-23', '2026-05-22', 0)
    releve('visa', '2026-06-23', '2026-07-22', -5_000)
    releve('visa', '2026-07-23', '2026-08-22', 0)
    expect(resume()).toEqual([])
  })

  it('signale un compte courant sans aucun relevé, et un relevé en retard', () => {
    compte('neuf', 'cheques')
    compte('carte', 'carte')
    releve('carte', '2026-09-21', '2026-10-20', -2_000)
    expect(resume()).toEqual(['carte attendu 2026-10-21 2026-11-20', 'neuf aucun'])
  })
})
