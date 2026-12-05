// L'écran des commandes Amazon : articles, débits appariés, retours ; et les choix faits sur les articles.
import { asc, desc, eq, inArray } from 'drizzle-orm'
import type { BD } from '../db'
import * as s from '../db/schema'
import { modifier, type Qui } from '../journal'
import { separer } from '../transactions'
import { aujourdhuiIso, ecart } from './commun'
import { apparierPieces } from './appariement'


export type Commande = typeof s.achatDetail.$inferSelect & {
  articles: (typeof s.achatArticle.$inferSelect)[]
  total: number
  operations: { id: string; date: string; cents: number; statut: string; categorie: string | null }[]
  apparie: 'oui' | 'partiel' | 'non'
}

export function commandes(t: BD, aujourdhui = aujourdhuiIso()) {
  apparierPieces(t, aujourdhui)
  const arts = t.select().from(s.achatArticle).orderBy(asc(s.achatArticle.expedition)).all()
  const opsIds = [...new Set(arts.map((a) => a.operationId).filter(Boolean))] as string[]
  const ops = opsIds.length
    ? t.select({ id: s.operation.id, date: s.operation.dateOperation, cents: s.operation.montantCents, statut: s.operation.statut, categorie: s.operation.categorieId }).from(s.operation).where(inArray(s.operation.id, opsIds)).all()
    : []
  const liste: Commande[] = t
    .select()
    .from(s.achatDetail)
    .orderBy(desc(s.achatDetail.date))
    .all()
    .map((d) => {
      const a = arts.filter((x) => x.detailId === d.id)
      const ids = [...new Set(a.map((x) => x.operationId).filter(Boolean))]
      const lies = a.filter((x) => x.operationId).length
      return { ...d, articles: a, total: a.reduce((x, y) => x + y.prixCents + y.taxesCents, 0), operations: ops.filter((o) => ids.includes(o.id)), apparie: lies === a.length ? 'oui' : lies ? 'partiel' : 'non' }
    })
  const retours = retoursSansRemboursement(t, aujourdhui)
  return { commandes: liste, retours }
}

/** Article retourné sans remboursement trouvé 21 jours plus tard. */
export function retoursSansRemboursement(t: BD, aujourdhui = aujourdhuiIso()) {
  apparierPieces(t, aujourdhui)
  return t
    .select({ a: s.achatArticle, commande: s.achatDetail.commande })
    .from(s.achatArticle)
    .innerJoin(s.achatDetail, eq(s.achatDetail.id, s.achatArticle.detailId))
    .all()
    .filter(({ a }) => a.retourneLe && !a.remboursementId && ecart(a.retourneLe, aujourdhui) > 21)
    .map(({ a, commande }) => ({ id: a.id, commande, article: a.article, dateRetour: a.retourneLe!, montantCents: a.prixCents + a.taxesCents, rembourseLe: a.rembourseLe }))
}

export function changerArticle(t: BD, id: string, v: { categorieId: string | null; bienId: string | null; etiquetteId: string | null }, qui: Qui) {
  const a = t.select().from(s.achatArticle).where(eq(s.achatArticle.id, id)).get()
  if (!a) throw new Error('Article introuvable.')
  if (v.categorieId && !t.select().from(s.categorie).where(eq(s.categorie.id, v.categorieId)).get()) throw new Error('Catégorie inconnue.')
  if (v.bienId && !t.select().from(s.bien).where(eq(s.bien.id, v.bienId)).get()) throw new Error('Bien inconnu.')
  if (v.etiquetteId && !t.select().from(s.etiquette).where(eq(s.etiquette.id, v.etiquetteId)).get()) throw new Error('Étiquette inconnue.')
  return modifier(t, 'achatArticle', id, v, qui, `${a.article.slice(0, 40)} : catégorie, bien ou étiquette`)
}

export function marquerRetour(t: BD, id: string, date: string | null, qui: Qui) {
  const a = t.select().from(s.achatArticle).where(eq(s.achatArticle.id, id)).get()
  if (!a) throw new Error('Article introuvable.')
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Date au format AAAA-MM-JJ.')
  return modifier(t, 'achatArticle', id, { retourneLe: date }, qui, `${a.article.slice(0, 40)} : ${date ? `retourné le ${date}` : 'retour effacé'}`)
}

/**
 * Sépare le débit d'une expédition par catégorie d'article. Les articles sans catégorie prennent celle de l'opération
 * (ou « Magasinage »). Une seule catégorie : rien à séparer.
 */
export function separerSelonArticles(t: BD, operationId: string, qui: Qui): number {
  const op = t.select().from(s.operation).where(eq(s.operation.id, operationId)).get()
  if (!op) throw new Error('Opération introuvable.')
  if (op.statut !== 'actif') throw new Error('Cette opération est déjà séparée.')
  const arts = t.select().from(s.achatArticle).where(eq(s.achatArticle.operationId, operationId)).all()
  const parCat = new Map<string, number>()
  for (const a of arts) {
    const c = a.categorieId ?? op.categorieId ?? 'magasinage'
    parCat.set(c, (parCat.get(c) ?? 0) + a.prixCents + a.taxesCents)
  }
  const total = [...parCat.values()].reduce((x, v) => x + v, 0)
  if (total !== Math.abs(op.montantCents)) throw new Error('Les articles ne font pas le montant de l’opération : rien n’est séparé.')
  if (parCat.size < 2) throw new Error('Tous les articles sont dans la même catégorie : rien à séparer. Changez d’abord la catégorie d’un article.')
  separer(t, operationId, [...parCat].map(([categorieId, montantCents]) => ({ categorieId, montantCents })), qui)
  return parCat.size
}
