// Au démarrage : copie de sécurité de la base, puis migrations Drizzle versionnées, puis données de base.
import fs from 'node:fs'
import path from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import type Database from 'better-sqlite3'
import { dossierDonnees, etatBase, modeDemo, type BD } from './index'
import { semerBase } from './base'
import { semerDemo } from './demo'
import { semerEtiquettes } from '../documents/etiquettes'
import { semerDemoDocuments } from '../documents/demo'

const COPIES_GARDEES = 5

export function dossierMigrations(): string {
  return process.env.BOUSSOLE_MIGRATIONS ?? path.join(/*turbopackIgnore: true*/ process.cwd(), 'drizzle')
}

/** Migrations encore à appliquer, d'après le journal de Drizzle et la table __drizzle_migrations. */
function migrationsEnAttente(sqlite: Database.Database, dossier: string): number {
  const journal = JSON.parse(fs.readFileSync(path.join(dossier, 'meta', '_journal.json'), 'utf8')) as { entries: unknown[] }
  const table = sqlite.prepare("select name from sqlite_master where type='table' and name='__drizzle_migrations'").get()
  if (!table) return journal.entries.length
  const n = (sqlite.prepare('select count(*) as n from __drizzle_migrations').get() as { n: number }).n
  return journal.entries.length - n
}

/** Copie la base dans DATA_DIR/avant-migration/ (VACUUM INTO) et ne garde que les 5 dernières copies. */
export function copierAvantMigration(sqlite: Database.Database, quand = new Date()): string {
  const dossier = path.join(dossierDonnees(), 'avant-migration')
  fs.mkdirSync(dossier, { recursive: true })
  const nom = `boussole-${quand.toISOString().replace(/[:.]/g, '-')}.sqlite`
  const cible = path.join(dossier, nom)
  sqlite.prepare('VACUUM INTO ?').run(cible)
  const copies = fs.readdirSync(dossier).filter((f) => f.endsWith('.sqlite')).sort()
  for (const f of copies.slice(0, Math.max(0, copies.length - COPIES_GARDEES))) fs.rmSync(path.join(dossier, f))
  return cible
}

export function preparerBase(): { migrations: number; copie: string | null } {
  const { sqlite, bd } = etatBase()
  const dossier = dossierMigrations()
  const attente = migrationsEnAttente(sqlite, dossier)
  const dejaRemplie = !!sqlite.prepare("select name from sqlite_master where type='table' and name='membre'").get()
  const copie = attente > 0 && dejaRemplie && !modeDemo() ? copierAvantMigration(sqlite) : null
  migrate(bd, { migrationsFolder: dossier })
  semer(bd)
  return { migrations: attente, copie }
}

export function semer(bd: BD) {
  semerBase(bd)
  semerEtiquettes(bd) // lot 4 : étiquettes fiscales
  if (modeDemo()) {
    semerDemo(bd)
    semerDemoDocuments(bd)
  }
}
