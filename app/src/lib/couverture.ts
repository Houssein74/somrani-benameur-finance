// Couverture des relevés, mois par mois : un chiffre mesuré n'est complet que si chaque compte du flux (chèques,
// cartes, marges) a un relevé qui couvre tout le mois. Mêmes sources que « Ce qui manque » (lib/manques.ts) : les
// périodes des documents publiés, reliées au compte par la table `solde`.
import { and, asc, eq, inArray, isNotNull } from 'drizzle-orm'
import type { BD } from './db'
import * as s from './db/schema'
import { nomMoisAnnee } from './format'
import { creer, modifier, type Qui } from './journal'

export type EtatMois = 'complet' | 'incomplet' | 'vide'
/** `attendu` : le relevé qui couvrira la fin du mois n'est pas encore dû (le cycle du compte n'est pas fini, plus
 *  quelques jours pour le recevoir) : il n'est pas en retard, juste pas encore arrivé. */
export type CouvertureMois = { mois: string; etat: EtatMois; manquants: { compteId: string; compte: string; attendu?: boolean }[] }

/** Les comptes dont le relevé compte pour la couverture : ceux du flux, actifs, à relevé attendu. */
const TYPES_COUVERTS = ['cheques', 'carte', 'marge'] as const

/** Écart toléré entre deux relevés qui se suivent (un relevé qui finit un vendredi, le suivant qui commence lundi). */
const JOINT_JOURS = 3
/** Un relevé couvre un cycle d'environ un mois ; il arrive quelques jours après la fin du cycle. */
const CYCLE_JOURS = 31
const RECEPTION_JOURS = 7


const jour = (d: string, n: number) => {
  const x = new Date(d + 'T12:00:00Z')
  x.setUTCDate(x.getUTCDate() + n)
  return x.toISOString().slice(0, 10)
}
const finMois = (m: string) => {
  const d = new Date(`${m}-01T12:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + 1, 0)
  return d.toISOString().slice(0, 10)
}

type Plage = { debut: string; fin: string; zero: boolean; ouverture?: number | null; cloture?: number | null }

/** Les périodes couvertes par les relevés publiés d'un compte, fusionnées. Une carte à zéro couvre jusqu'au relevé suivant. */
function plages(t: BD, compteId: string, carte: boolean): Plage[] {
  const releves = t
    .selectDistinct({ debut: s.document.periodeDebut, fin: s.document.periodeFin, solde: s.solde.soldeCents, date: s.solde.date })
    .from(s.solde)
    .innerJoin(s.document, eq(s.document.id, s.solde.documentId))
    .where(and(eq(s.solde.compteId, compteId), eq(s.document.statut, 'publie'), isNotNull(s.document.periodeFin)))
    .orderBy(asc(s.document.periodeFin))
    .all()
  // Un même relevé peut donner plusieurs soldes : on garde celui de la fin de période.
  const parFin = new Map<string, Plage>()
  for (const r of releves) {
    const fin = r.fin!
    const debut = r.debut ?? jour(fin, -30)
    const p = parFin.get(fin)
    const ouverture = r.date === jour(debut, -1) ? r.solde : (p?.ouverture ?? null)
    if (!p || r.date === fin) parFin.set(fin, { debut: p && p.debut < debut ? p.debut : debut, fin, zero: carte && r.date === fin && r.solde === 0, ouverture, cloture: r.date === fin ? r.solde : (p?.cloture ?? null) })
    else p.ouverture = ouverture
  }
  const triees = [...parFin.values()].sort((a, b) => a.debut.localeCompare(b.debut))
  const res: Plage[] = []
  for (const p of triees) {
    const der = res[res.length - 1]
    // Fusion : contigu (au joint près), chevauchant, après une carte à zéro, ou une carte dont le relevé suivant
    // s'ouvre au solde où le précédent a fermé : une carte peu utilisée n'a pas de relevé sans opération.
    const sansActivite = carte && der && der.cloture != null && p.ouverture != null && der.cloture === p.ouverture
    if (der && (p.debut <= jour(der.fin, JOINT_JOURS + 1) || der.zero || sansActivite)) {
      if (p.fin > der.fin) {
        der.fin = p.fin
        der.zero = p.zero
        der.cloture = p.cloture
      }
    } else res.push({ ...p })
  }
  return res
}

/** Vrai si la plage [de, a] est couverte, au joint près. */
function couvre(ps: Plage[], de: string, a: string, ouvertJusquAuBout: boolean): boolean {
  return ps.some((p) => p.debut <= jour(de, JOINT_JOURS) && (p.fin >= jour(a, -JOINT_JOURS) || (ouvertJusquAuBout && p === ps[ps.length - 1] && p.zero)))
}
function touche(ps: Plage[], de: string, a: string): boolean {
  return ps.some((p) => p.debut <= a && p.fin >= de)
}

/** Les relevés que vous avez dit inexistants (aucune opération ce mois-là, par exemple) : ils ne manquent plus.
 *  Gardés dans un réglage, au journal, donc annulables ; rétablis depuis Réglages › Comptes. */
export const CLE_SANS_RELEVE = 'releves-sans-objet'
export type SansReleve = { compteId: string; mois: string }

export function relevesSansObjet(t: BD): SansReleve[] {
  const v = t.select().from(s.parametre).where(eq(s.parametre.cle, CLE_SANS_RELEVE)).get()?.valeur
  return Array.isArray(v) ? (v as SansReleve[]).filter((x) => x && typeof x.compteId === 'string' && /^\d{4}-\d{2}$/.test(x.mois)) : []
}

/** Marque (ou rétablit) le relevé d'un compte pour un mois. */
export function marquerSansReleve(t: BD, x: SansReleve, inexistant: boolean, qui: Qui, nomCompte: string) {
  const avant = relevesSansObjet(t)
  const sans = avant.filter((y) => !(y.compteId === x.compteId && y.mois === x.mois))
  const valeur = inexistant ? [...sans, x].sort((a, b) => a.mois.localeCompare(b.mois)) : sans
  const resume = inexistant ? `Pas de relevé pour ${nomCompte}, ${nomMoisAnnee(x.mois)} (aucune opération)` : `Relevé de ${nomCompte}, ${nomMoisAnnee(x.mois)}, attendu de nouveau`
  if (t.select().from(s.parametre).where(eq(s.parametre.cle, CLE_SANS_RELEVE)).get()) modifier(t, 'parametre', CLE_SANS_RELEVE, { valeur }, qui, resume)
  else creer(t, 'parametre', { cle: CLE_SANS_RELEVE, valeur }, qui, resume)
}

/** Pour chaque mois, les comptes du flux (chèques, cartes, marges) dont le relevé ne couvre pas tout le mois. */
export function couverture(t: BD, mois: string[], aujourdhui = new Date().toISOString().slice(0, 10)): CouvertureMois[] {
  const cs = t
    .select()
    .from(s.compte)
    .where(and(eq(s.compte.actif, true), eq(s.compte.releveAttendu, true), inArray(s.compte.type, [...TYPES_COUVERTS])))
    .orderBy(asc(s.compte.institution), asc(s.compte.nom))
    .all()
  const parCompte = cs
    .map((c) => ({ c, nom: `${c.nom}${c.derniers4 ? ` ··${c.derniers4}` : ''}`, ps: plages(t, c.id, c.type === 'carte') }))
    // Un compte sans aucun relevé n'a pas de date d'ouverture connue : « Ce qui manque » le signale déjà.
    .filter((x) => x.ps.length > 0)
  const sansObjet = new Set(relevesSansObjet(t).map((x) => `${x.compteId}|${x.mois}`))
  return mois.map((m) => {
    const de = `${m}-01`
    let a = finMois(m)
    const veille = jour(aujourdhui, -1)
    if (a > veille) a = veille
    const manquants: CouvertureMois['manquants'] = []
    let unRecu = false
    for (const x of parCompte) {
      // Un compte ouvert après le mois ne manque pas.
      if (x.ps[0].debut > jour(a, -JOINT_JOURS)) continue
      if (touche(x.ps, de, a)) unRecu = true
      if (!couvre(x.ps, de, a, true) && !sansObjet.has(`${x.c.id}|${m}`)) {
        // Le trou est après le dernier relevé et le suivant n'est pas encore dû : en attente, pas manquant.
        const der = x.ps[x.ps.length - 1]
        const attendu = der.fin >= jour(de, -JOINT_JOURS) && der.fin < a && jour(der.fin, CYCLE_JOURS + RECEPTION_JOURS) >= aujourdhui
        manquants.push({ compteId: x.c.id, compte: x.nom, ...(attendu ? { attendu: true } : {}) })
      }
    }
    const etat: EtatMois = a < de ? 'vide' : !unRecu ? 'vide' : manquants.length ? 'incomplet' : 'complet'
    return { mois: m, etat, manquants: etat === 'vide' ? [] : manquants }
  })
}

export type ResumeCouverture = {
  complets: number
  /** Relevés pas encore dus (cycle pas fini) parmi `manquants` ; s'ils sont tous en attente, rien n'est en retard. */
  attendus: number
  /** Mois qui ont au moins un relevé (complets ou incomplets). */
  mesures: number
  total: number
  manquants: { mois: string; compte: string; compteId?: string; attendu?: boolean }[]
  /** « complet », « il manque Visa ··0002 de novembre 2026 », « 9 mois mesurés sur 12 ». */
  phrase: string
}

export function resumeCouverture(c: CouvertureMois[]): ResumeCouverture {
  const complets = c.filter((x) => x.etat === 'complet').length
  const mesures = c.filter((x) => x.etat !== 'vide').length
  const manquants = c.flatMap((x) => x.manquants.map((m) => ({ mois: x.mois, compte: m.compte, ...(m.compteId ? { compteId: m.compteId } : {}), ...(m.attendu ? { attendu: true } : {}) })))
  const attendus = manquants.filter((m) => m.attendu).length
  // Les relevés pas encore dus ne manquent pas : la phrase parle des autres, puis les mentionne à part.
  const enRetard = manquants.filter((m) => !m.attendu)
  const enPlus = enRetard.length && attendus ? `, et ${attendus === 1 ? '1 relevé pas encore dû' : `${attendus} relevés pas encore dus`}` : ''
  let phrase: string
  if (complets === c.length) phrase = 'complet'
  else if (mesures === c.length && manquants.length && attendus === manquants.length) {
    const moisA = [...new Set(manquants.map((m) => m.mois))]
    phrase = `${attendus === 1 ? `le relevé de ${manquants[0].compte} n’est pas encore arrivé` : `${attendus} relevés pas encore arrivés`} pour ${moisA.length === 1 ? nomMoisAnnee(moisA[0]) : `${moisA.length} mois`} (${attendus === 1 ? 'son cycle n’est pas fini' : 'leur cycle n’est pas fini'})`
  }
  else if (mesures < c.length) {
    phrase = `${mesures} mois mesurés sur ${c.length}`
    if (enRetard.length) phrase += `, et ${enRetard.length === 1 ? `il manque ${enRetard[0].compte} de ${nomMoisAnnee(enRetard[0].mois)}` : `${enRetard.length} relevés manquent`}`
  } else if (enRetard.length === 1) phrase = `il manque ${enRetard[0].compte} de ${nomMoisAnnee(enRetard[0].mois)}${enPlus}`
  else {
    const comptes = [...new Set(enRetard.map((m) => m.compte))]
    const nMois = new Set(enRetard.map((m) => m.mois)).size
    phrase = (comptes.length === 1 ? `il manque ${comptes[0]} de ${enRetard.length} mois` : `il manque ${enRetard.length} relevés, dans ${nMois} mois`) + enPlus
  }
  return { complets, attendus, mesures, total: c.length, manquants, phrase }
}
