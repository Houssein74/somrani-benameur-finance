// Notre plan : une cible par mois, figée le jour où la famille fige le plan, et le suivi des mois clos contre elle.
// Le plan est la série mois par mois du simulateur (saisons, boni à son mois) pour le scénario choisi, « Vos mesures »
// par défaut ; il est enregistré dans `parametre` (clé `plan`) et ne bouge plus quand de nouveaux relevés arrivent.
// Seuls les mois clos et complets (couverture des relevés) sont comparés ; un mois incomplet attend son relevé.
// Le détecteur « Plan de redressement » lit planDeRedressement : il ne parle qu'au-delà de SEUIL_RETARD_CENTS de retard
// cumulé, deux mois comparés de suite. Montants des cibles en dollars (comme le moteur), du suivi en cents.
import { eq } from 'drizzle-orm'
import type { BD } from '../db'
import * as s from '../db/schema'
import { creer, modifier, type Qui } from '../journal'
import { operationsEntre } from '../analyses'
import { flux } from '../ledger/definitions'
import { couverture } from '../couverture'
import { mesure } from '../ensemble'
import { dateCourte, montant, nomMoisAnnee } from '../format'
import { construireBase } from '../simulateur/base'
import { lancer, VERSION_MOTEUR } from '../simulateur/moteur'
import { fluxMesure, pontBudget, serieMensuelle, type LignePont, type MoisProjete } from '../simulateur/lecture'
import { preReglages, type Leviers } from '../simulateur/scenarios'
import { aujourdhuiLocal, finDeMois, moisDe, moisPlus } from './dates'

export const CLE_PLAN = 'plan'
/** Le nombre de mois figés. */
export const MOIS_DU_PLAN = 36
/** Le détecteur parle quand le retard cumulé dépasse 1 000 $ … */
export const SEUIL_RETARD_CENTS = 100_000
/** … à la fin de deux mois comparés de suite. */
export const MOIS_DE_SUITE = 2

/** Des 12 mois mesurés à la première année du plan, tel que calculé le jour où il est figé (dollars par an). */
export type PassagePlan = { debut: string; fin: string; an: number; flux: number; budgetAn: number; lignes: LignePont[] }

export type PlanFige = {
  /** AAAA-MM-JJ. */
  figeLe: string
  /** Le nom du scénario (« Vos mesures »). */
  nom: string
  leviers: Leviers
  versionMoteur: string
  /** Surplus (positif) ou déficit (négatif) visé chaque mois, en dollars, du premier mois après les relevés. */
  cibles: MoisProjete[]
  passage?: PassagePlan
}

/** Ce que le détecteur « Plan de redressement » lit (forme gardée), complété par le suivi mois par mois. */
export type SuiviPlan = {
  /** Le dernier mois comparé (AAAA-MM). */
  moisClos: string
  /** Flux visé et flux mesuré de ce mois. */
  cibleCents: number
  reelCents: number
  /** Le retard cumulé au-delà duquel le détecteur parle (SEUIL_RETARD_CENTS). */
  cibleMensuelleCents: number
  /** Somme (réel − cible) des mois comparés depuis le début du plan ; négatif = en retard. */
  cumulEcartCents: number
  /** Les mois comparés, en cents. */
  mois: { mois: string; cible: number; reel: number }[]
  /** Égal à cumulEcartCents. */
  ecartCumule: number
  figeLe: string
}

export type EtatMoisPlan = 'compare' | 'incomplet' | 'vide' | 'en-cours' | 'a-venir'
export type MoisPlan = {
  mois: string
  etat: EtatMoisPlan
  cibleCents: number
  /** Le flux mesuré, seulement pour un mois comparé. */
  reelCents: number | null
  /** Les relevés qui manquent à un mois incomplet. */
  manquants: string[]
  /** Cumuls depuis le début du plan. Le réel cumulé n'existe qu'à un mois comparé. */
  planCumuleCents: number
  reelCumuleCents: number | null
  ecartCumuleCents: number
}

export type Suivi = {
  plan: PlanFige
  mois: MoisPlan[]
  compares: MoisPlan[]
  /** Mois clos qui attendent un relevé (incomplets ou sans relevé). */
  enAttente: MoisPlan[]
  ecartCumuleCents: number
  /** Vrai quand le retard cumulé dépasse le seuil deux mois comparés de suite (le détecteur parle). */
  alerte: boolean
  dernierClos: string
}

const cents = (dollars: number) => Math.round(dollars * 100)

export function lirePlan(t: BD): PlanFige | null {
  const v = t.select().from(s.parametre).where(eq(s.parametre.cle, CLE_PLAN)).get()?.valeur as PlanFige | undefined
  if (!v || typeof v !== 'object' || !Array.isArray(v.cibles) || !v.cibles.length || !v.figeLe) return null
  return v
}

/** Le plan que donnerait le scénario aujourd'hui (aperçu avant de figer, et contenu de « Figer le plan »). null : pas de projection. */
export function planPropose(t: BD, aujourdhui = aujourdhuiLocal(), scenario = 'mesures'): PlanFige | null {
  const b = construireBase(t, aujourdhui)
  if (!b) return null
  const sc = preReglages(b).find((x) => x.id === scenario) ?? preReglages(b)[0]
  const serie = serieMensuelle(b.base, sc.p, MOIS_DU_PLAN)
  // Hypothèses incomplètes : le moteur ne projette pas, pas de cible honnête.
  if (serie.length < 12 || serie.some((m) => !Number.isFinite(m.ecart))) return null
  const k = lancer(b.base, sc.p).k
  const lignes = pontBudget(b, sc.p)
  const passage: PassagePlan | undefined = b.mesure ? { debut: b.mesure.debut, fin: b.mesure.fin, an: k.anPlein, flux: fluxMesure(b), budgetAn: k.budgetAn1 * 12, lignes } : undefined
  return {
    figeLe: aujourdhui,
    nom: sc.nom,
    leviers: sc.p,
    versionMoteur: VERSION_MOTEUR,
    cibles: serie.map((m) => ({ mois: m.mois, ecart: Math.round(m.ecart * 100) / 100 })),
    ...(passage ? { passage } : {}),
  }
}

/** « Figer le plan » (premier plan) ou « Refaire le plan » (remplace les cibles) ; journalisé, donc annulable. */
export function figerPlan(t: BD, qui: Qui, aujourdhui = aujourdhuiLocal(), scenario = 'mesures'): PlanFige {
  const p = planPropose(t, aujourdhui, scenario)
  if (!p) throw new Error('La projection ne se calcule pas encore : terminez la mise en route.')
  const deja = t.select().from(s.parametre).where(eq(s.parametre.cle, CLE_PLAN)).get()
  const quoi = `« ${p.nom} », ${p.cibles.length} mois dès ${nomMoisAnnee(p.cibles[0].mois)}`
  if (deja) modifier(t, 'parametre', CLE_PLAN, { valeur: p }, qui, `Refaire le plan : ${quoi}`)
  else creer(t, 'parametre', { cle: CLE_PLAN, valeur: p }, qui, `Figer le plan : ${quoi}`)
  return p
}

/**
 * Le passage des 12 mois mesurés à la première année du plan, en cents : chaque ligne arrondie, la dernière (« Autres »)
 * ferme le passage au cent près. `ecart` = somme des lignes = première année moins flux mesuré.
 */
export function passageEnCents(p: PassagePlan): { flux: number; budgetAn: number; ecart: number; lignes: (LignePont & { cents: number })[] } {
  const flux = cents(p.flux)
  const budgetAn = cents(p.budgetAn)
  const ecart = budgetAn - flux
  const lignes = p.lignes.map((l) => ({ ...l, cents: cents(l.montant) }))
  const i = lignes.findIndex((l) => l.cle === 'autres')
  const k = i >= 0 ? i : lignes.length - 1
  if (k >= 0) lignes[k].cents = ecart - lignes.reduce((a, l, j) => (j === k ? a : a + l.cents), 0)
  return { flux, budgetAn, ecart, lignes }
}

/** Le suivi du plan figé : chaque mois du plan, comparé s'il est clos et complet. null : aucun plan figé. */
export function suiviPlan(t: BD, aujourdhui = aujourdhuiLocal()): Suivi | null {
  const plan = lirePlan(t)
  if (!plan) return null
  const enCours = moisDe(aujourdhui)
  const dernierClos = moisPlus(enCours, -1)
  const clos = plan.cibles.map((c) => c.mois).filter((m) => m <= dernierClos)
  const ops = clos.length ? operationsEntre(t, `${clos[0]}-01`, finDeMois(clos[clos.length - 1])) : []
  const parMois = new Map<string, typeof ops>()
  for (const o of ops) {
    const m = moisDe(o.dateOperation)
    parMois.set(m, [...(parMois.get(m) ?? []), o])
  }
  const cov = couverture(t, clos, aujourdhui)
  const mes = mesure({ mois: clos, couverture: cov }, parMois.keys())
  const incomplets = new Set(mes.incomplets)
  const vides = new Set(mes.vides)
  let planCumule = 0
  let ecart = 0
  const mois: MoisPlan[] = plan.cibles.map((c) => {
    const cible = cents(c.ecart)
    planCumule += cible
    const etat: EtatMoisPlan = c.mois > enCours ? 'a-venir' : c.mois === enCours ? 'en-cours' : vides.has(c.mois) ? 'vide' : incomplets.has(c.mois) ? 'incomplet' : 'compare'
    const reel = etat === 'compare' ? flux(parMois.get(c.mois) ?? []) : null
    if (reel != null) ecart += reel - cible
    const connus = cov.find((x) => x.mois === c.mois)?.manquants.map((x) => x.compte) ?? []
    const manquants = etat === 'incomplet' ? (connus.length ? connus : ['les relevés du mois']) : []
    return { mois: c.mois, etat, cibleCents: cible, reelCents: reel, manquants, planCumuleCents: planCumule, reelCumuleCents: reel != null ? planCumule + ecart : null, ecartCumuleCents: ecart }
  })
  const compares = mois.filter((m) => m.etat === 'compare')
  const derniers = compares.slice(-MOIS_DE_SUITE)
  const alerte = derniers.length === MOIS_DE_SUITE && derniers.every((m) => -m.ecartCumuleCents > SEUIL_RETARD_CENTS)
  return { plan, mois, compares, enAttente: mois.filter((m) => m.etat === 'incomplet' || m.etat === 'vide'), ecartCumuleCents: ecart, alerte, dernierClos }
}

/**
 * Ce que lit le détecteur « Plan de redressement » : le suivi au dernier mois comparé, seulement quand le retard cumulé
 * dépasse SEUIL_RETARD_CENTS à la fin de deux mois comparés de suite. Sinon null, et le détecteur se tait.
 */
export function planDeRedressement(bd: BD, aujourdhui: string): SuiviPlan | null {
  const sv = suiviPlan(bd, aujourdhui)
  if (!sv || !sv.alerte) return null
  const der = sv.compares[sv.compares.length - 1]
  return {
    moisClos: der.mois,
    cibleCents: der.cibleCents,
    reelCents: der.reelCents ?? 0,
    cibleMensuelleCents: SEUIL_RETARD_CENTS,
    cumulEcartCents: sv.ecartCumuleCents,
    mois: sv.compares.map((m) => ({ mois: m.mois, cible: m.cibleCents, reel: m.reelCents ?? 0 })),
    ecartCumule: sv.ecartCumuleCents,
    figeLe: sv.plan.figeLe,
  }
}

/** Le titre de l'écran Notre plan et sa réponse courte dans le sommaire, tirés du suivi (la conclusion, au présent). */
export function conclusionPlan(sv: Suivi | null): { titre: string; courte: string; attention: boolean } {
  if (!sv) return { titre: 'Aucun plan figé : figez « Vos mesures » pour suivre chaque mois', courte: 'Pas encore figé', attention: false }
  const n = sv.compares.length
  const du = `Plan du ${dateCourte(sv.plan.figeLe)}`
  if (!n) {
    const attend = sv.enAttente[0]
    if (attend) return { titre: `${du} : ${nomMoisAnnee(attend.mois)} attend un relevé pour être comparé`, courte: 'En attente d’un relevé', attention: false }
    const premier = sv.plan.cibles[0].mois
    return { titre: `${du} : ${nomMoisAnnee(premier)} est le premier mois suivi, comparé une fois clos`, courte: 'Premier mois en cours', attention: false }
  }
  const apres = `après ${n} mois`
  const e = sv.ecartCumuleCents
  if (e >= 0) return { titre: `Le plan tient : ${montant(e)} d’avance ${apres}`, courte: `${montant(e, { signe: true })} ${apres}`, attention: false }
  return { titre: `Le plan prend du retard : ${montant(-e)} ${apres}`, courte: `${montant(e, { signe: true })} ${apres}`, attention: sv.alerte }
}
