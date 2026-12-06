// Abonnements : les prélèvements récurrents repérés seuls dans les relevés (même marchand, montant stable, chaque
// mois ou chaque année), plus ceux ajoutés à la main, avec ce que vous en avez décidé (à annuler, à bloquer, annulé).
import { and, eq, isNull, lt, sql } from 'drizzle-orm'
import type { BD } from './db'
import * as s from './db/schema'
import { creer, modifier, type Qui } from './journal'

export type Frequence = 'mensuel' | 'annuel'
export type Statut = (typeof s.STATUTS_ABONNEMENT)[number]
export const STATUT_LIBELLE: Record<Statut, string> = { actif: 'actif', a_annuler: 'à annuler', a_bloquer: 'à bloquer', annule: 'annulé' }

export type Abonnement = {
  marchandId: string
  nom: string
  categorie: string | null
  categorieId: string | null
  frequence: Frequence
  /** Dernier montant prélevé, en cents (positif). */
  montantCents: number
  /** Coût par mois (un abonnement annuel compte pour 1/12). */
  parMoisCents: number
  dernier: string
  prochain: string
  n: number
  /** Prélevé dans les 3 derniers mois connus. */
  payeCes3Mois: boolean
  /** Plus prélevé depuis plus de deux échéances : sans doute arrêté. */
  arrete: boolean
  hausse: { de: number; a: number } | null
  statut: Statut
  depuis: string | null
  note: string | null
  aLaMain: boolean
  /** Prélevé de nouveau après avoir été marqué à annuler, à bloquer ou annulé. */
  revient: { date: string; cents: number } | null
}

const jours = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000)
const plus = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
const mediane = (xs: number[]) => {
  const t = [...xs].sort((a, b) => a - b)
  const m = Math.floor(t.length / 2)
  return t.length % 2 ? t[m] : (t[m - 1] + t[m]) / 2
}

/** Le jour le plus récent des données : les relevés arrivent avec retard, « aujourd'hui » serait trompeur. */
export function dernierJour(bd: BD): string | null {
  return bd.select({ d: sql<string | null>`max(${s.operation.dateOperation})` }).from(s.operation).get()?.d ?? null
}

/** Reconnaît la fréquence d'une suite de prélèvements, ou null si ce n'est pas un abonnement. */
export function frequenceDe(dates: string[], montants: number[]): Frequence | null {
  if (dates.length < 2) return null
  const ecarts = dates.slice(1).map((d, i) => jours(dates[i], d))
  // Montant stable : d'un prélèvement au suivant, au plus 15 % (ou 2 $) d'écart, sauf une hausse de prix de temps en temps.
  const pareils = montants.slice(1).filter((m, i) => Math.abs(m - montants[i]) <= Math.max(200, montants[i] * 0.15)).length
  if (pareils < (montants.length - 1) * 0.75) return null
  const e = mediane(ecarts)
  if (dates.length >= 3 && e >= 26 && e <= 35 && ecarts.filter((x) => x >= 20 && x <= 40).length >= ecarts.length * 0.75) return 'mensuel'
  if (e >= 350 && e <= 380) return 'annuel'
  return null
}

export function abonnements(bd: BD): Abonnement[] {
  const fin = dernierJour(bd)
  if (!fin) return []
  const debut = plus(fin, -790) // deux ans et plus, pour voir revenir un abonnement annuel
  const decisions = new Map(bd.select().from(s.abonnement).all().map((a) => [a.marchandId, a]))
  const ops = bd
    .select({ m: s.operation.marchandId, d: s.operation.dateOperation, c: s.operation.montantCents, nom: s.marchand.nom, cat: s.categorie.nom, catId: s.operation.categorieId })
    .from(s.operation)
    .innerJoin(s.marchand, eq(s.marchand.id, s.operation.marchandId))
    .leftJoin(s.categorie, eq(s.categorie.id, s.operation.categorieId))
    .where(and(eq(s.operation.statut, 'actif'), isNull(s.operation.groupeTransfert), lt(s.operation.montantCents, 0), sql`${s.operation.dateOperation} >= ${debut}`, sql`coalesce(${s.operation.nature}, 'depense') in ('depense', 'interets')`))
    .orderBy(s.operation.marchandId, s.operation.dateOperation)
    .all()
  const parMarchand = new Map<string, typeof ops>()
  for (const o of ops) parMarchand.set(o.m!, [...(parMarchand.get(o.m!) ?? []), o])
  const res: Abonnement[] = []
  for (const [m, liste] of parMarchand) {
    const dec = decisions.get(m)
    // Plusieurs débits le même jour comptent pour un prélèvement.
    const parJour = new Map<string, number>()
    for (const o of liste) parJour.set(o.d, (parJour.get(o.d) ?? 0) - o.c)
    const dates = [...parJour.keys()]
    const montants = [...parJour.values()]
    const freq = frequenceDe(dates, montants) ?? (dec ? (dates.length >= 2 && jours(dates.at(-2)!, dates.at(-1)!) > 300 ? 'annuel' : 'mensuel') : null)
    if (!freq) continue
    const dernier = dates.at(-1)!
    const pasJours = freq === 'mensuel' ? 30 : 365
    const montantCents = montants.at(-1)!
    const precedents = montants.slice(-4, -1)
    const ref = precedents.length ? mediane(precedents) : montantCents
    const hausse = precedents.length && montantCents > ref * 1.05 && montantCents - ref >= 200 ? { de: Math.round(ref), a: montantCents } : null
    const apres = dec && dec.statut !== 'actif' ? dates.find((d) => d > dec.depuis) : undefined
    res.push({
      marchandId: m,
      nom: liste[0].nom,
      categorie: liste.at(-1)!.cat,
      categorieId: liste.at(-1)!.catId,
      frequence: freq,
      montantCents,
      parMoisCents: freq === 'mensuel' ? montantCents : Math.round(montantCents / 12),
      dernier,
      prochain: plus(dernier, pasJours),
      n: dates.length,
      payeCes3Mois: jours(dernier, fin) <= 92,
      arrete: jours(dernier, fin) > pasJours * 2 + 5,
      hausse,
      statut: dec?.statut ?? 'actif',
      depuis: dec?.depuis ?? null,
      note: dec?.note ?? null,
      aLaMain: dec?.aLaMain ?? false,
      revient: apres ? { date: apres, cents: parJour.get(apres)! } : null,
    })
  }
  // Ajoutés à la main sans prélèvement récent : gardés, pour ne pas les perdre de vue.
  for (const [m, dec] of decisions) {
    if (res.some((a) => a.marchandId === m)) continue
    const mm = bd.select().from(s.marchand).where(eq(s.marchand.id, m)).get()
    if (!mm) continue
    res.push({ marchandId: m, nom: mm.nom, categorie: null, categorieId: null, frequence: 'mensuel', montantCents: 0, parMoisCents: 0, dernier: '', prochain: '', n: 0, payeCes3Mois: false, arrete: true, hausse: null, statut: dec.statut, depuis: dec.depuis, note: dec.note, aLaMain: dec.aLaMain, revient: null })
  }
  return res.sort((a, b) => b.parMoisCents - a.parMoisCents)
}

export function resume(liste: Abonnement[]) {
  const vivants = liste.filter((a) => !a.arrete && a.statut !== 'annule')
  return {
    coutMois: vivants.reduce((x, a) => x + a.parMoisCents, 0),
    annulesAn: liste.filter((a) => a.statut === 'annule').reduce((x, a) => x + a.parMoisCents * 12, 0),
    aFaireAn: liste.filter((a) => (a.statut === 'a_annuler' || a.statut === 'a_bloquer') && !a.arrete).reduce((x, a) => x + a.parMoisCents * 12, 0),
    revenus: liste.filter((a) => a.revient).length,
  }
}

/** Enregistre votre décision sur un abonnement (et l'ajoute s'il ne l'était pas encore : « ajouter à la main »). */
export function decider(bd: BD, v: { marchandId: string; statut: Statut; note?: string | null; aLaMain?: boolean }, qui: Qui, aujourdhui = new Date().toISOString().slice(0, 10)) {
  const m = bd.select().from(s.marchand).where(eq(s.marchand.id, v.marchandId)).get()
  if (!m) throw new Error('Marchand introuvable.')
  const a = bd.select().from(s.abonnement).where(eq(s.abonnement.marchandId, v.marchandId)).get()
  const note = v.note?.trim() || null
  if (!a)
    return creer(bd, 'abonnement', { id: `ab-${v.marchandId}`, marchandId: v.marchandId, statut: v.statut, depuis: aujourdhui, note, aLaMain: !!v.aLaMain }, qui, `${m.nom} : ${STATUT_LIBELLE[v.statut]}`)
  return modifier(bd, 'abonnement', a.id, { statut: v.statut, note, ...(a.statut !== v.statut ? { depuis: aujourdhui } : {}) }, qui, `${m.nom} : ${STATUT_LIBELLE[v.statut]}`)
}

/** La liste en CSV pour Excel (point-virgule, virgule décimale), avec « Payé ces 3 mois ? ». */
export function abonnementsCsv(liste: Abonnement[], champ: (v: string | number | null) => string): string {
  const d = (c: number) => (c / 100).toFixed(2).replace('.', ',')
  const tete = ['Service', 'Catégorie', 'Fréquence', 'Dernier montant', 'Par mois', 'Par an', 'Dernier prélèvement', 'Prochain', 'Payé ces 3 mois ?', 'Statut', 'Note']
  const lignes = liste.map((a) =>
    [a.nom, a.categorie, a.frequence, d(a.montantCents), d(a.parMoisCents), d(a.parMoisCents * 12), a.dernier, a.arrete ? '' : a.prochain, a.payeCes3Mois ? 'Oui' : 'Non', STATUT_LIBELLE[a.statut], a.note].map(champ).join(';'),
  )
  return '﻿' + [tete.join(';'), ...lignes].join('\r\n') + '\r\n'
}
