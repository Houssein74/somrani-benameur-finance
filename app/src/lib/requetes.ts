// Lectures pour les écrans. Les écritures passent par les actions serveur et le journal.
import { asc, desc, eq, sql } from 'drizzle-orm'
import { bd } from './db'
import * as s from './db/schema'
import { revenusDepenses, flux, type OpComptable } from './ledger/definitions'

export const membre = (id: string) => bd().select().from(s.membre).where(eq(s.membre.id, id)).get()
export const membres = () => bd().select().from(s.membre).orderBy(asc(s.membre.nom)).all()
export const biens = () => bd().select().from(s.bien).all()
export const categories = () => bd().select().from(s.categorie).orderBy(asc(s.categorie.ordre)).all()

export function comptes() {
  return bd()
    .select({ c: s.compte, d: s.dette, nbOps: sql<number>`(select count(*) from operation o where o.compte_id = ${s.compte.id})` })
    .from(s.compte)
    .leftJoin(s.dette, eq(s.dette.compteId, s.compte.id))
    .orderBy(asc(s.compte.institution), asc(s.compte.nom))
    .all()
}

export function dernierSolde(compteId: string) {
  return bd().select().from(s.solde).where(eq(s.solde.compteId, compteId)).orderBy(desc(s.solde.date)).limit(1).get()
}

export function operations(limite = 300) {
  return bd()
    .select({ o: s.operation, compte: s.compte.nom, typeCompte: s.compte.type, categorie: s.categorie.nom })
    .from(s.operation)
    .innerJoin(s.compte, eq(s.compte.id, s.operation.compteId))
    .leftJoin(s.categorie, eq(s.categorie.id, s.operation.categorieId))
    .orderBy(desc(s.operation.dateOperation), asc(s.operation.id))
    .limit(limite)
    .all()
}

export function journalRecent(limite = 50) {
  return bd().select().from(s.journal).orderBy(desc(s.journal.id)).limit(limite).all()
}

export function compter() {
  const n = (t: string) => (bd().get(sql.raw(`select count(*) as n from ${t}`)) as { n: number }).n
  return { comptes: n('compte'), operations: n('operation'), journal: n('journal') }
}

/** Flux et résultat d'un mois, selon les règles comptables. */
export function bilanMois(mois: string) {
  const rows = bd()
    .select({ dateOperation: s.operation.dateOperation, montantCents: s.operation.montantCents, nature: s.operation.nature, statut: s.operation.statut, typeCompte: s.compte.type, categorieId: s.operation.categorieId })
    .from(s.operation)
    .innerJoin(s.compte, eq(s.compte.id, s.operation.compteId))
    .where(sql`substr(${s.operation.dateOperation}, 1, 7) = ${mois}`)
    .all() as OpComptable[]
  return { flux: flux(rows), ...revenusDepenses(rows), n: rows.length }
}

export function dernierMoisAvecOperations(): string | null {
  const r = bd().select({ m: sql<string>`max(substr(${s.operation.dateOperation}, 1, 7))` }).from(s.operation).get()
  return r?.m ?? null
}
