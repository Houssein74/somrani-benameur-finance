// Ouverture de la base SQLite (mode WAL) dans DATA_DIR.
// En mode démo, une base séparée (demo.sqlite) remplie de données fictives : la vraie base n'est jamais touchée.
import Database from 'better-sqlite3'
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import fs from 'node:fs'
import path from 'node:path'
import * as schema from './schema'

export type BD = BetterSQLite3Database<typeof schema>

export function dossierDonnees(): string {
  return path.resolve(/*turbopackIgnore: true*/ process.env.DATA_DIR ?? path.join(/*turbopackIgnore: true*/ process.cwd(), 'data'))
}

export function modeDemo(): boolean {
  return process.env.BOUSSOLE_DEMO === '1'
}

export function cheminBase(): string {
  return path.join(dossierDonnees(), modeDemo() ? 'demo.sqlite' : 'boussole.sqlite')
}

type Etat = { sqlite: Database.Database; bd: BD; chemin: string }
const g = globalThis as unknown as { __boussoleBD?: Etat }

/** Ouvre une base à un chemin donné (utilisé aussi par les tests, avec ':memory:'). */
export function ouvrirBase(chemin: string): Etat {
  if (chemin !== ':memory:') fs.mkdirSync(path.dirname(chemin), { recursive: true })
  const sqlite = new Database(chemin)
  sqlite.pragma('journal_mode = WAL')
  sqlite.pragma('foreign_keys = ON')
  sqlite.pragma('busy_timeout = 5000')
  return { sqlite, bd: drizzle(sqlite, { schema }), chemin }
}

export function etatBase(): Etat {
  const chemin = cheminBase()
  if (!g.__boussoleBD || g.__boussoleBD.chemin !== chemin) g.__boussoleBD = ouvrirBase(chemin)
  return g.__boussoleBD
}

export function bd(): BD {
  return etatBase().bd
}
