// Historique de commandes Amazon (export CSV en bloc, une ou deux fois par an) : reconnu par ses en-têtes, sans IA.
// Il enrichit les dépenses (articles, catégories, retours), n'en crée jamais. Le fichier des retours (remboursements)
// est reconnu aussi. Les adresses et numéros de suivi du fichier ne sont jamais gardés.
import { eq, inArray } from 'drizzle-orm'
import type { BD } from '../db'
import * as s from '../db/schema'
import type { Contenu } from '../ingestion/types'
import { dateOk, nouvelId } from './commun'

const norm = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** Colonnes connues : export « Your Orders » (Retail.OrderHistory) et ancien rapport « Items ». */
const COLONNES = {
  commande: ['order id'],
  date: ['order date'],
  article: ['product name', 'title'],
  quantite: ['quantity'],
  prixUnitaire: ['unit price'],
  taxeUnitaire: ['unit price tax'],
  sousTotal: ['shipment item subtotal', 'item subtotal'],
  sousTotalTaxe: ['shipment item subtotal tax', 'item subtotal tax'],
  total: ['total owed', 'item total'],
  expedition: ['ship date', 'shipment date'],
  paiement: ['payment instrument type', 'payment instrument'],
  statut: ['order status'],
  site: ['website'],
}
const RETOURS = { commande: ['orderid', 'order id'], date: ['refundcompletiondate', 'refund completion date'], montant: ['amountrefunded', 'amount refunded'], statut: ['status'] }

export type ArticleLu = { article: string; quantite: number; prixCents: number; taxesCents: number; expedition: string | null; paiement: string | null }
export type CommandeLue = { commande: string; date: string; marchand: string; articles: ArticleLu[] }
export type RetourLu = { commande: string; date: string; montantCents: number }
export type AmazonLu = { genre: 'commandes'; commandes: CommandeLue[] } | { genre: 'retours'; retours: RetourLu[] }

function index(entetes: string[], noms: string[]): number {
  const n = entetes.map((e) => norm(e).replace(/ /g, ''))
  for (const x of noms) {
    const i = n.indexOf(x.replace(/ /g, ''))
    if (i >= 0) return i
  }
  return -1
}

const cents = (v: string | undefined) => {
  const t = (v ?? '').replace(/[^0-9.,-]/g, '')
  if (!t) return 0
  // « 1,234.56 » (format Amazon) ou « 1234,56 »
  const n = /,\d{2}$/.test(t) && !t.includes('.') ? Number(t.replace(',', '.')) : Number(t.replace(/,/g, ''))
  return Number.isFinite(n) ? Math.round(n * 100) : 0
}
const jour = (v: string | undefined) => {
  const t = (v ?? '').trim()
  const iso = t.match(/^(\d{4}-\d{2}-\d{2})/)
  if (iso) return iso[1]
  const us = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/)
  if (us) {
    const a = us[3].length === 2 ? `20${us[3]}` : us[3]
    return `${a}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}`
  }
  return null
}

/** Reconnaît et lit un export Amazon ; null si ce n'en est pas un. */
export function lireAmazon(c: Contenu): AmazonLu | null {
  if (c.genre !== 'tableur') return null
  for (const f of c.feuilles) {
    const [entetes, ...lignes] = f.lignes
    if (!entetes) continue
    const iCmd = index(entetes, COLONNES.commande)
    const iArt = index(entetes, COLONNES.article)
    const iDate = index(entetes, COLONNES.date)
    if (iCmd >= 0 && iArt >= 0 && iDate >= 0) {
      const g = (l: string[], noms: string[]) => {
        const i = index(entetes, noms)
        return i >= 0 ? l[i] : undefined
      }
      const par = new Map<string, CommandeLue>()
      for (const l of lignes) {
        const commande = (l[iCmd] ?? '').trim()
        const date = jour(l[iDate])
        if (!commande || !date) continue
        if (/cancel|annul/i.test(g(l, COLONNES.statut) ?? '')) continue
        const quantite = Math.max(1, Number(g(l, COLONNES.quantite)) || 1)
        // Le sous-total de l'expédition, sinon prix unitaire × quantité ; les taxes de même.
        const sous = cents(g(l, COLONNES.sousTotal))
        const prixCents = sous || cents(g(l, COLONNES.prixUnitaire)) * quantite || cents(g(l, COLONNES.total))
        const tx = cents(g(l, COLONNES.sousTotalTaxe)) || cents(g(l, COLONNES.taxeUnitaire)) * quantite
        const exp = jour(g(l, COLONNES.expedition))
        const site = (g(l, COLONNES.site) ?? '').toLowerCase()
        const cmd = par.get(commande) ?? { commande, date, marchand: site.includes('amazon.com') && !site.includes('.ca') ? 'Amazon.com' : 'Amazon', articles: [] }
        cmd.articles.push({ article: (l[iArt] ?? '').trim().slice(0, 200) || 'Article', quantite, prixCents, taxesCents: tx, expedition: exp, paiement: (g(l, COLONNES.paiement) ?? '').trim().slice(0, 60) || null })
        par.set(commande, cmd)
      }
      if (par.size) return { genre: 'commandes', commandes: [...par.values()] }
    }
    const rCmd = index(entetes, RETOURS.commande)
    const rMontant = index(entetes, RETOURS.montant)
    const rDate = index(entetes, RETOURS.date)
    if (rCmd >= 0 && rMontant >= 0 && rDate >= 0) {
      const retours: RetourLu[] = []
      for (const l of lignes) {
        const commande = (l[rCmd] ?? '').trim()
        const date = jour(l[rDate])
        const m = cents(l[rMontant])
        if (commande && date && m > 0) retours.push({ commande, date, montantCents: m })
      }
      if (retours.length) return { genre: 'retours', retours }
    }
  }
  return null
}

/** Enregistre un export Amazon. Une commande déjà connue (même numéro) est mise à jour, jamais doublée. */
export function enregistrerAmazon(bd: BD, documentId: string, a: AmazonLu): string {
  return bd.transaction((tx) => {
    const t = tx as unknown as BD
    if (a.genre === 'retours') {
      let n = 0
      for (const r of a.retours) {
        const d = t.select().from(s.achatDetail).where(eq(s.achatDetail.commande, r.commande)).get()
        if (!d) continue
        // Le remboursement va à l'article retourné de la commande ; faute de savoir lequel, au premier non remboursé.
        const arts = t.select().from(s.achatArticle).where(eq(s.achatArticle.detailId, d.id)).all()
        const a1 = arts.find((x) => x.rembourseCents == null && x.prixCents + x.taxesCents === r.montantCents) ?? arts.find((x) => x.rembourseCents == null)
        if (!a1) continue
        t.update(s.achatArticle).set({ rembourseCents: r.montantCents, rembourseLe: r.date, retourneLe: a1.retourneLe ?? r.date }).where(eq(s.achatArticle.id, a1.id)).run()
        n++
      }
      return `${n} remboursement${n > 1 ? 's' : ''} Amazon relié${n > 1 ? 's' : ''} à ${n > 1 ? 'leurs' : 'sa'} commande`
    }
    let nArt = 0
    for (const c of a.commandes) {
      const deja = t.select().from(s.achatDetail).where(eq(s.achatDetail.commande, c.commande)).get()
      if (deja) {
        // Les choix faits sur les articles (catégorie, bien, étiquette, retour) sont gardés : on ne refait que le manquant.
        const connus = t.select().from(s.achatArticle).where(eq(s.achatArticle.detailId, deja.id)).all()
        if (connus.length >= c.articles.length) continue
        t.delete(s.achatArticle).where(inArray(s.achatArticle.id, connus.filter((x) => !x.categorieId && !x.bienId && !x.etiquetteId && !x.retourneLe).map((x) => x.id))).run()
      }
      const id = deja?.id ?? nouvelId('cmd')
      if (!deja) t.insert(s.achatDetail).values({ id, documentId, marchand: c.marchand, commande: c.commande, date: c.date }).run()
      const restants = t.select().from(s.achatArticle).where(eq(s.achatArticle.detailId, id)).all()
      for (const x of c.articles) {
        if (restants.some((r) => r.article === x.article && r.prixCents === x.prixCents)) continue
        t.insert(s.achatArticle).values({ id: nouvelId('art'), detailId: id, article: x.article, quantite: x.quantite, prixCents: x.prixCents, taxesCents: x.taxesCents, expedition: dateOk(x.expedition), paiement: x.paiement }).run()
        nArt++
      }
    }
    return `${a.commandes.length} commande${a.commandes.length > 1 ? 's' : ''} Amazon, ${nArt} article${nArt > 1 ? 's' : ''}`
  })
}
