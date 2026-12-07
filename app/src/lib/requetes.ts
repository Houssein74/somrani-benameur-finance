// Lectures pour les écrans. Les écritures passent par les actions serveur et le journal.
import { and, asc, desc, eq, inArray, isNull, notInArray, sql } from 'drizzle-orm'
import { bd } from './db'
import * as s from './db/schema'
import { relevesManquants as manques } from './manques'
import { revenusDepenses, flux, type OpComptable } from './ledger/definitions'

export const membre = (id: string) => bd().select().from(s.membre).where(eq(s.membre.id, id)).get()
export const membres = () => bd().select().from(s.membre).orderBy(asc(s.membre.nom)).all()
/** Les biens, chacun avec sa dernière valeur connue. */
export const biens = () =>
  bd()
    .select()
    .from(s.bien)
    .all()
    .map((b) => ({ ...b, valeur: bd().select().from(s.evaluation).where(eq(s.evaluation.bienId, b.id)).orderBy(desc(s.evaluation.date)).limit(1).get() ?? null }))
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
    // Un paiement coupé en capital et intérêts se voit par ses deux parts ; une ligne remplacée par une meilleure source, pas du tout.
    .where(notInArray(s.operation.statut, ['ventile', 'remplace']))
    .orderBy(desc(s.operation.dateOperation), asc(s.operation.id))
    .limit(limite)
    .all()
}

export function journalRecent(limite = 50) {
  return bd().select().from(s.journal).orderBy(desc(s.journal.id)).limit(limite).all()
}

export function compter() {
  const n = (t: string) => (bd().get(sql.raw(`select count(*) as n from ${t}`)) as { n: number }).n
  const aClasser = (
    bd().get(
      sql.raw(`select count(*) as n from operation where statut = 'actif' and categorie_id is null and groupe_transfert is null and nature in ('depense', 'remboursement')`),
    ) as { n: number }
  ).n
  return { comptes: n('compte'), operations: n('operation'), journal: n('journal'), aClasser }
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

// Ingestion -------------------------------------------------------------------------------------------------

export const nbAVerifier = () => (bd().select({ n: sql<number>`count(*)` }).from(s.aVerifier).where(isNull(s.aVerifier.resoluLe)).get()?.n ?? 0)

export const casOuverts = () =>
  bd()
    .select({ c: s.aVerifier, doc: s.document })
    .from(s.aVerifier)
    .leftJoin(s.document, eq(s.document.id, s.aVerifier.documentId))
    .where(isNull(s.aVerifier.resoluLe))
    .orderBy(asc(s.aVerifier.creeLe))
    .all()

export const documents = (limite = 100) => bd().select().from(s.document).orderBy(desc(s.document.recuLe)).limit(limite).all()
export const documentParId = (id: string) => bd().select().from(s.document).where(eq(s.document.id, id)).get()
export const enCours = () => bd().select({ n: sql<number>`count(*)` }).from(s.document).where(inArray(s.document.statut, ['recu', 'en_lecture'])).get()?.n ?? 0

export function operationsDuDocument(id: string) {
  return bd()
    .select({ o: s.operation, compte: s.compte.nom, typeCompte: s.compte.type, categorie: s.categorie.nom })
    .from(s.operation)
    .innerJoin(s.compte, eq(s.compte.id, s.operation.compteId))
    .leftJoin(s.categorie, eq(s.categorie.id, s.operation.categorieId))
    .where(eq(s.operation.documentId, id))
    .orderBy(asc(s.operation.dateOperation), asc(s.operation.rang))
    .all()
}

export type { Manque } from './manques'
/** Ce qui manque, compte par compte (voir lib/manques). */
export const relevesManquants = (aujourdhui?: string) => manques(bd(), aujourdhui)

/**
 * Textes de paiements qui reviennent sur les comptes chèques et marge (au moins 3 fois) : les suggestions du champ
 * « Texte des paiements » d'une dette. Ceux qui parlent de prêt passent en premier.
 */
export function motifsDePaiements(): string[] {
  const lignes = bd()
    .select({ d: s.operation.descriptionMasquee, n: sql<number>`count(*)` })
    .from(s.operation)
    .innerJoin(s.compte, eq(s.compte.id, s.operation.compteId))
    .where(and(inArray(s.compte.type, ['cheques', 'marge']), sql`${s.operation.montantCents} < 0`, isNull(s.operation.parentId), isNull(s.operation.groupeTransfert)))
    .groupBy(s.operation.descriptionMasquee)
    .having(sql`count(*) >= 3`)
    .all()
  const pret = /PRET|HYP|LOAN|MORTGAGE|FINANC|AUTO|CREDIT/i
  return lignes
    .sort((a, b) => Number(pret.test(b.d)) - Number(pret.test(a.d)) || b.n - a.n)
    .slice(0, 20)
    .map((x) => x.d)
}

/** Combien de paiements de chaque dette sont coupés, exactement ou par estimation. */
export type EstimeParPret = { pret: string; paiements: number; premier: string; dernier: string; interetsCents: number; capitalCents: number }
export function paiementsCoupes(): { exacts: number; estimes: number; parPret: EstimeParPret[] } {
  const n = (regle: string) => bd().select({ n: sql<number>`count(distinct ${s.operation.parentId})` }).from(s.operation).where(eq(s.operation.regleId, regle)).get()?.n ?? 0
  // Le nom du prêt est au bout de la description de chaque part : « … (intérêts estimés, Prêt toiture) ».
  const parts = bd()
    .select({ parent: s.operation.parentId, d: s.operation.descriptionMasquee, date: s.operation.dateOperation, m: s.operation.montantCents, nature: s.operation.nature })
    .from(s.operation)
    .where(eq(s.operation.regleId, 'estimation'))
    .all()
  const par = new Map<string, EstimeParPret>()
  const vus = new Set<string>()
  for (const p of parts) {
    const pret = /\((?:capital|intérêts) estimés?, (.+)\)$/.exec(p.d)?.[1]
    if (!pret) continue
    const e = par.get(pret) ?? { pret, paiements: 0, premier: p.date, dernier: p.date, interetsCents: 0, capitalCents: 0 }
    if (p.parent && !vus.has(p.parent)) {
      vus.add(p.parent)
      e.paiements++
    }
    if (p.nature === 'interets') e.interetsCents += -p.m
    else e.capitalCents += -p.m
    if (p.date < e.premier) e.premier = p.date
    if (p.date > e.dernier) e.dernier = p.date
    par.set(pret, e)
  }
  return { exacts: n('ventilation'), estimes: n('estimation'), parPret: [...par.values()].sort((a, b) => a.pret.localeCompare(b.pret)) }
}

/** La dernière entrée du journal écrite par ce membre : le bandeau « Annuler » ne défait que ce qui vient après. */
export const dernierJournal = (qui: string): number =>
  bd().select({ id: sql<number>`coalesce(max(${s.journal.id}), 0)` }).from(s.journal).where(eq(s.journal.qui, qui)).get()?.id ?? 0
