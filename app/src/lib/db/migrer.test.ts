import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { ouvrirBase } from '.'
import { semerBase } from './base'
import * as s from './schema'

const migrations = path.resolve(__dirname, '../../../drizzle')

describe('migration « un seul duplex »', () => {
  it('fond l’ancienne « Maison » dans le Duplex : comptes, opérations et valeurs suivent', () => {
    const e = ouvrirBase(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'boussole-migrer-')), 'b.sqlite'))
    migrate(e.bd, { migrationsFolder: migrations })
    semerBase(e.bd)
    // Remet la base telle qu'avant la migration : trois biens, des liens vers « maison ».
    e.bd.insert(s.bien).values({ id: 'maison', nom: 'Maison' }).run()
    e.sqlite.prepare("update bien set nom = 'Duplex (logement loué)' where id = 'duplex'").run()
    e.bd.insert(s.compte).values({ id: 'hypo', institution: 'Banque Exemple', nom: 'Hypothèque exemple', type: 'hypotheque', bienId: 'maison' }).run()
    e.bd.insert(s.evaluation).values({ bienId: 'maison', date: '2026-02-01', valeurCents: 100_000, source: 'evaluation' }).run()
    const journal = JSON.parse(fs.readFileSync(path.join(migrations, 'meta', '_journal.json'), 'utf8')) as { entries: { tag: string; when: number }[] }
    const m = journal.entries.find((x) => x.tag === '0005_un_seul_duplex')!
    // Drizzle ne rejoue que ce qui suit la dernière migration appliquée : on défait aussi celles d'après.
    e.sqlite.prepare('alter table marchand drop column classe_par').run()
    e.sqlite.prepare('delete from __drizzle_migrations where created_at >= ?').run(m.when)

    migrate(e.bd, { migrationsFolder: migrations })
    semerBase(e.bd)
    expect(e.bd.select().from(s.bien).all().map((b) => [b.id, b.nom])).toEqual([
      ['duplex', 'Duplex'],
      ['chalet', 'Chalet'],
    ])
    expect(e.bd.select().from(s.compte).all()[0].bienId).toBe('duplex')
    expect(e.bd.select().from(s.evaluation).all()).toMatchObject([{ bienId: 'duplex', valeurCents: 100_000 }])
    e.sqlite.close()
  })
})
