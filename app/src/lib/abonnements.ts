// Abonnements : les prélèvements récurrents repérés seuls dans les relevés (même marchand, montant stable, chaque
// mois ou chaque année), plus ceux ajoutés à la main, avec ce que vous en avez décidé (à annuler, à bloquer, annulé).
import { and, eq, isNull, lt, sql } from 'drizzle-orm'
import type { BD } from './db'
import * as s from './db/schema'
import { creer, modifier, type Qui } from './journal'
import { choisirPaiements, enregistrerFrais } from './analyses'

export type Frequence = 'mensuel' | 'annuel'
export type Statut = (typeof s.STATUTS_ABONNEMENT)[number]
export const STATUT_LIBELLE: Record<Statut, string> = { actif: 'actif', a_annuler: 'à annuler', a_bloquer: 'à bloquer', annule: 'annulé' }

/** Où ranger un prélèvement récurrent : un vrai abonnement (à garder ou annuler), ou un frais qui n'en est pas un. */
export const GENRES = {
  abonnement: 'Abonnement',
  frais_fixe: 'Frais fixe ou facture',
  chalet: 'Frais du chalet',
  duplex: 'Frais du duplex',
  assurance_pret: 'Assurance de prêt (duplex)',
} as const
export type Genre = keyof typeof GENRES
export const CLE_GENRES = 'prelevements-genre'
/** Catégories de factures et d'assurances : des frais fixes, pas des abonnements. */
const CATEGORIES_FRAIS = ['assurances', 'maison', 'frais']

export function genresChoisis(bd: BD): Record<string, Genre> {
  const v = bd.select().from(s.parametre).where(eq(s.parametre.cle, CLE_GENRES)).get()?.valeur
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
  return Object.fromEntries(Object.entries(v as Record<string, string>).filter(([, g]) => g in GENRES)) as Record<string, Genre>
}

export type Abonnement = {
  marchandId: string
  /** Où il est rangé : choisi par vous, sinon déduit (frais d'un bien, catégorie de facture ou d'assurance). */
  genre: Genre
  genreChoisi: boolean
  nom: string
  categorie: string | null
  categorieId: string | null
  frequence: Frequence
  /** Dernier montant prélevé, en cents (positif). */
  montantCents: number
  /** Coût par mois (un abonnement annuel compte pour 1/12). */
  parMoisCents: number
  /** Payé depuis le 1er janvier de l'année des dernières données. */
  anneeCents: number
  /** L'année entière s'il continue : payé à date, plus les prélèvements attendus d'ici le 31 décembre. */
  anneeEstimeeCents: number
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

/**
 * Services connus pour être des abonnements : reconnus dès un seul prélèvement (un abonnement annuel ne se voit
 * qu'une fois par an), et même quand le montant change (dollars américains convertis, changement de forfait).
 * Les paiements par PayPal portent le nom du marchand derrière (« PAYPAL *GODADDY ») : ils sont reconnus aussi.
 */
export const SERVICES_CONNUS =
  /GOOGLE\s*\*?\s*(ONE|GEMINI|STORAGE|WORKSPACE|GSUITE|SERVICES|PLAY)|ANTHROPIC|CLAUDE\s*\.?\s*AI|OPENAI|CHATGPT|GODADDY|NAMECHEAP|SQUARESPACE|WIX|AMAZON\s*PRIME|AMZN\s*PRIME|PRIME\s*VIDEO|NETFLIX|SPOTIFY|APPLE\s*\.?\s*COM|ICLOUD|MICROSOFT|MSFT|ADOBE|DROPBOX|YOUTUBE|DISNEY|CRAVE|AUDIBLE|LINKEDIN|GITHUB|NOTION|CANVA|1PASSWORD|NORDVPN|PATREON|ZOOM\.US|MIDJOURNEY|PERPLEXITY/i

/** La fréquence d'un service connu : un seul prélèvement depuis moins de 13 mois = annuel ; sinon l'écart médian. */
function frequenceConnue(dates: string[], fin: string): Frequence | null {
  if (dates.length === 1) return jours(dates[0], fin) <= 400 ? 'annuel' : null
  const e = mediane(dates.slice(1).map((d, i) => jours(dates[i], d)))
  return e >= 20 && e <= 40 ? 'mensuel' : e >= 300 && e <= 400 ? 'annuel' : null
}

export function abonnements(bd: BD): Abonnement[] {
  const fin = dernierJour(bd)
  if (!fin) return []
  const debut = plus(fin, -790) // deux ans et plus, pour voir revenir un abonnement annuel
  const decisions = new Map(bd.select().from(s.abonnement).all().map((a) => [a.marchandId, a]))
  const choisis = genresChoisis(bd)
  // Ce qui est déjà un frais d'un bien (par le texte de ses relevés, ou ses paiements liés) en est un ici aussi.
  const fraisB = bd.select().from(s.fraisBien).all()
  const liesB = bd.select({ d: s.fraisPaiement.description, bien: s.fraisBien.bienId }).from(s.fraisPaiement).innerJoin(s.fraisBien, eq(s.fraisBien.id, s.fraisPaiement.fraisId)).where(eq(s.fraisPaiement.choix, 'lie')).all()
  const norm = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
  const bienDe = (nom: string, descriptions: string[]): Genre | null => {
    const n = norm(nom)
    const f = fraisB.find((x) => x.motif && n.includes(norm(x.motif)))
    const l = liesB.find((x) => descriptions.includes(norm(x.d)))
    const b = f?.bienId ?? l?.bien
    return b === 'chalet' || b === 'duplex' ? b : null
  }
  const genreDe = (m: string, nom: string, cat: string | null, descriptions: string[]): [Genre, boolean] =>
    choisis[m] ? [choisis[m], true] : [bienDe(nom, descriptions) ?? (cat && CATEGORIES_FRAIS.includes(cat) ? 'frais_fixe' : 'abonnement'), false]
  const ops = bd
    .select({ m: s.operation.marchandId, d: s.operation.dateOperation, c: s.operation.montantCents, nom: s.marchand.nom, cat: s.categorie.nom, catId: s.operation.categorieId, desc: s.operation.descriptionMasquee })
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
    const connu = SERVICES_CONNUS.test(liste[0].nom) || SERVICES_CONNUS.test(liste.at(-1)!.desc)
    // Ajouté à la main avec un seul prélèvement : un abonnement annuel.
    const freq =
      frequenceDe(dates, montants) ??
      (connu ? frequenceConnue(dates, fin) : null) ??
      (dec ? (dates.length === 1 || jours(dates.at(-2)!, dates.at(-1)!) > 300 ? 'annuel' : 'mensuel') : null)
    if (!freq) continue
    const dernier = dates.at(-1)!
    const pasJours = freq === 'mensuel' ? 30 : 365
    const montantCents = montants.at(-1)!
    const precedents = montants.slice(-4, -1)
    const ref = precedents.length ? mediane(precedents) : montantCents
    const hausse = precedents.length && montantCents > ref * 1.05 && montantCents - ref >= 200 ? { de: Math.round(ref), a: montantCents } : null
    const apres = dec && dec.statut !== 'actif' ? dates.find((d) => d > dec.depuis) : undefined
    const an = fin.slice(0, 4)
    const anneeCents = dates.filter((d) => d.startsWith(an)).reduce((x, d) => x + parJour.get(d)!, 0)
    let aVenir = 0
    if (!(jours(dernier, fin) > pasJours * 2 + 5) && (dec?.statut ?? 'actif') !== 'annule')
      for (let d = plus(dernier, pasJours); d <= `${an}-12-31`; d = plus(d, pasJours)) if (d > fin) aVenir += montantCents
    const [genre, genreChoisi] = genreDe(m, liste[0].nom, liste.at(-1)!.catId, [...new Set(liste.map((o) => norm(o.desc)))])
    res.push({
      marchandId: m,
      genre,
      genreChoisi,
      nom: liste[0].nom,
      categorie: liste.at(-1)!.cat,
      categorieId: liste.at(-1)!.catId,
      frequence: freq,
      montantCents,
      parMoisCents: freq === 'mensuel' ? montantCents : Math.round(montantCents / 12),
      anneeCents,
      anneeEstimeeCents: anneeCents + aVenir,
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
    res.push({ marchandId: m, genre: choisis[m] ?? 'abonnement', genreChoisi: !!choisis[m], nom: mm.nom, categorie: null, categorieId: null, frequence: 'mensuel', montantCents: 0, parMoisCents: 0, anneeCents: 0, anneeEstimeeCents: 0, dernier: '', prochain: '', n: 0, payeCes3Mois: false, arrete: true, hausse: null, statut: dec.statut, depuis: dec.depuis, note: dec.note, aLaMain: dec.aLaMain, revient: null })
  }
  return res.sort((a, b) => b.parMoisCents - a.parMoisCents)
}

export function resume(tous: Abonnement[]) {
  // Les frais fixes et les frais des biens ne sont pas des abonnements : ni dans le coût, ni dans les économies.
  const liste = tous.filter((a) => a.genre === 'abonnement')
  const vivants = liste.filter((a) => !a.arrete && a.statut !== 'annule')
  return {
    coutMois: vivants.reduce((x, a) => x + a.parMoisCents, 0),
    /** Payé depuis le 1er janvier, et l'année entière au rythme actuel (tous, annulés compris pour ce qui est payé). */
    annee: liste.reduce((x, a) => x + a.anneeCents, 0),
    anneeEstimee: liste.reduce((x, a) => x + a.anneeEstimeeCents, 0),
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
  const tete = ['Service', 'Catégorie', 'Fréquence', 'Dernier montant', 'Par mois', 'Par an', 'Payé cette année', 'Année entière estimée', 'Dernier prélèvement', 'Prochain', 'Payé ces 3 mois ?', 'Statut', 'Note']
  const lignes = liste.map((a) =>
    [a.nom, a.categorie, a.frequence, d(a.montantCents), d(a.parMoisCents), d(a.parMoisCents * 12), d(a.anneeCents), d(a.anneeEstimeeCents), a.dernier, a.arrete ? '' : a.prochain, a.payeCes3Mois ? 'Oui' : 'Non', STATUT_LIBELLE[a.statut], a.note].map(champ).join(';'),
  )
  return '﻿' + [tete.join(';'), ...lignes].join('\r\n') + '\r\n'
}

/**
 * Range un prélèvement récurrent. Vers le chalet, le duplex ou l'assurance de prêt : il devient aussi un frais de ce
 * bien (s'il ne l'est pas déjà), ses paiements des deux dernières années liés ; les suivants, semblables, suivent seuls.
 */
export function rangerPrelevement(bd: BD, marchandId: string, genre: Genre, qui: Qui) {
  const m = bd.select().from(s.marchand).where(eq(s.marchand.id, marchandId)).get()
  if (!m) throw new Error('Marchand introuvable.')
  const valeur = { ...genresChoisis(bd), [marchandId]: genre }
  const resumeTxt = `${m.nom} rangé : ${GENRES[genre]}`
  if (bd.select().from(s.parametre).where(eq(s.parametre.cle, CLE_GENRES)).get()) modifier(bd, 'parametre', CLE_GENRES, { valeur }, qui, resumeTxt)
  else creer(bd, 'parametre', { cle: CLE_GENRES, valeur }, qui, resumeTxt)
  if (genre !== 'chalet' && genre !== 'duplex' && genre !== 'assurance_pret') return
  const bienId = genre === 'chalet' ? 'chalet' : 'duplex'
  const a = abonnements(bd).find((x) => x.marchandId === marchandId)
  const nom = genre === 'assurance_pret' ? `Assurance de prêt (${m.nom})` : m.nom
  const fraisId = enregistrerFrais(bd, bienId, { nom, montantCents: a && a.montantCents ? a.parMoisCents : null, periode: 'mois', motif: a && a.montantCents ? null : m.nom }, qui)
  const fin = dernierJour(bd)
  const ops = fin
    ? bd.select({ id: s.operation.id }).from(s.operation).where(and(eq(s.operation.marchandId, marchandId), eq(s.operation.statut, 'actif'), lt(s.operation.montantCents, 0), sql`${s.operation.dateOperation} >= ${plus(fin, -790)}`)).all().map((x) => x.id)
    : []
  if (ops.length) choisirPaiements(bd, fraisId, ops, ops, qui)
}
