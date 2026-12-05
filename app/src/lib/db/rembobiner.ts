// Pour les tests : défait les migrations à partir d'une date, comme si la base venait d'une version d'avant.
// Les tables créées sont supprimées, les colonnes ajoutées retirées ; les migrations de données ne se défont pas.
import fs from 'node:fs'
import path from 'node:path'
import type Database from 'better-sqlite3'

export type EntreeJournal = { tag: string; when: number }

export const journalMigrations = (dossier: string): EntreeJournal[] =>
  (JSON.parse(fs.readFileSync(path.join(dossier, 'meta', '_journal.json'), 'utf8')) as { entries: EntreeJournal[] }).entries

export function rembobiner(sqlite: Database.Database, dossier: string, depuis: number): EntreeJournal[] {
  const defaites = journalMigrations(dossier).filter((e) => e.when >= depuis)
  for (const e of [...defaites].reverse()) {
    const sql = fs.readFileSync(path.join(dossier, `${e.tag}.sql`), 'utf8')
    for (const [, t, c] of sql.matchAll(/ALTER TABLE `(\w+)` ADD `(\w+)`/g)) sqlite.prepare(`alter table ${t} drop column ${c}`).run()
    for (const [, t] of sql.matchAll(/CREATE TABLE `(\w+)`/g)) sqlite.prepare(`drop table if exists ${t}`).run()
  }
  sqlite.prepare('delete from __drizzle_migrations where created_at >= ?').run(depuis)
  return defaites
}
