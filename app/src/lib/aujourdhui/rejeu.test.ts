import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { ouvrirBase } from '../db'
import { semerBase } from '../db/base'
import * as s from '../db/schema'
import { copieAu, lundiDe, rejouer } from './rejeu'

const plus = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

function base(chemin = ':memory:') {
  const e = ouvrirBase(chemin)
  migrate(e.bd, { migrationsFolder: path.resolve(__dirname, '../../../drizzle') })
  semerBase(e.bd)
  const bd = e.bd
  bd.insert(s.compte).values([{ id: 'carte', institution: 'Banque Exemple', nom: 'Carte', type: 'carte' }, { id: 'hypo', institution: 'Banque Exemple', nom: 'Hypothèque A', type: 'hypotheque' }]).run()
  bd.insert(s.dette).values({ compteId: 'hypo', taux: 4, finTerme: '2026-11-20' }).run()
  bd.insert(s.solde).values({ compteId: 'hypo', date: '2025-12-01', soldeCents: -30_000_000 }).run()
  bd.insert(s.document).values({ id: 'releve-oct', sha256: 'x', nomOriginal: 'fictif.pdf', taille: 1, genre: 'pdf', cheminArchive: 'a', statut: 'publie', recuLe: '2026-12-01', periodeDebut: '2026-10-01', periodeFin: '2026-10-31' }).run()
  const ops: (typeof s.operation.$inferInsert)[] = []
  for (let i = 0; i < 12; i++) {
    const m = new Date(Date.UTC(2025, 11 + i, 1)).toISOString().slice(0, 7)
    ops.push({ id: `epi-${m}`, compteId: 'carte', dateOperation: `${m}-12`, montantCents: m === '2026-10' ? -200_000 : -90_000, descriptionMasquee: 'EPICERIE', nature: 'depense', categorieId: 'epicerie', documentId: m === '2026-10' ? 'releve-oct' : null })
  }
  bd.insert(s.operation).values(ops).run()
  bd.insert(s.budget).values({ categorieId: 'epicerie', periode: 'mois', montantCents: 100_000, depuis: '2026-11-29' }).run()
  return e
}

describe('rejeu d’Aujourd’hui', () => {
  it('lundiDe rend le lundi de la semaine', () => {
    expect(lundiDe('2026-12-05')).toBe('2026-11-30') // samedi → lundi d'avant
    expect(lundiDe('2026-11-30')).toBe('2026-11-30')
  })

  it('une copie au lundi oublie ce qu’on ne savait pas encore, sans toucher la vraie base', () => {
    const e = base()
    const c = copieAu(e.sqlite.serialize(), '2026-11-02') // relevé d'octobre connu seulement le 3 nov.
    const n = (c.sqlite.prepare('select count(*) n from operation').get() as { n: number }).n
    expect(n).toBe(10) // décembre 2025 à septembre 2026 ; octobre et novembre pas encore là
    expect((e.sqlite.prepare('select count(*) n from operation').get() as { n: number }).n).toBe(12)
    c.sqlite.close()
  })

  it('montre le budget dépassé de plus de 50 % et l’échéance chaque lundi de J-14 à sa date', () => {
    const e = base()
    const r = rejouer(e.sqlite, '2026-12-05', 12)
    expect(r.semaines).toHaveLength(12)
    expect(r.budgets.find((b) => b.cle.includes('2026-10'))?.vuLe).toBeTruthy()
    const ech = r.echeances.find((x) => x.cle.includes('renouvellement:hypo'))!
    expect(ech.lundisAttendus).toEqual(['2026-11-09', '2026-11-16'])
    expect(ech.lundisManques).toEqual([])
    expect(plus(ech.date, 0)).toBe('2026-11-20')
  })

  it('rejoue aussi une vraie base sur disque, en mode WAL', () => {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'rejeu-wal-'))
    try {
      const e = base(path.join(dossier, 'b.sqlite'))
      expect(e.sqlite.pragma('journal_mode', { simple: true })).toBe('wal')
      const r = rejouer(e.sqlite, '2026-12-05', 2)
      expect(r.semaines).toHaveLength(2)
      e.sqlite.close()
    } finally {
      fs.rmSync(dossier, { recursive: true, force: true })
    }
  })
})
