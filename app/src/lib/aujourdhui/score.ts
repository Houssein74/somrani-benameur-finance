// Le classement d'« Aujourd'hui », exactement comme la spec (section Détecteurs) :
//   score = poids × impact × urgence × confiance × nouveauté
//   impact = min(1, √(|effet en $ sur 12 mois| ÷ 5 000))
// Échéances non réglées : urgence 1,0 à 7 jours ou moins (ou date dépassée), 0,4 + 0,6 × (30 − j) ÷ 23 entre 8 et 30,
// 0,4 au-delà ; nouveauté toujours 1,0. Autres : urgence 0,7 pendant 10 jours après un mois clos, 0,4 sinon ;
// nouveauté 1,0, puis 0,5 déjà vu sans suite, 0,2 après 3 affichages, de retour à 1,0 si le montant change de plus de 20 %.
// Plancher : un budget dépassé de plus de 50 % sur un mois clos vaut au moins 0,30. Affiché si score ≥ 0,15, au plus 5.
import type { Candidat } from './types'
import { joursEntre } from './dates'

export const SCORE_MIN = 0.15
export const MAX_ELEMENTS = 5

export const impactDe = (c: Pick<Candidat, 'effetAnCents' | 'impactFixe'>) =>
  c.impactFixe ?? Math.min(1, Math.sqrt(Math.abs(c.effetAnCents ?? 0) / 100 / 5000))

export function urgenceEcheance(joursRestants: number): number {
  if (joursRestants <= 7) return 1
  if (joursRestants <= 30) return 0.4 + (0.6 * (30 - joursRestants)) / 23
  return 0.4
}

export function urgenceDe(c: Pick<Candidat, 'genre' | 'date' | 'depuis'>, aujourdhui: string): number {
  if (c.genre === 'echeance' && c.date) return urgenceEcheance(joursEntre(aujourdhui, c.date))
  if (c.depuis && joursEntre(c.depuis, aujourdhui) <= 10 && joursEntre(c.depuis, aujourdhui) >= 0) return 0.7
  return 0.4
}

/** L'état d'un élément d'un jour à l'autre (table detection). */
export type Etat = { nbAffichages: number; vueLe: string | null; montantVuCents: number | null }

export const montantChange = (avant: number | null | undefined, maintenant: number | undefined) =>
  avant != null && maintenant != null && avant !== 0 ? Math.abs(maintenant - avant) / Math.abs(avant) > 0.2 : false

export function nouveauteDe(c: Pick<Candidat, 'genre' | 'montantCents'>, etat: Etat | undefined, aujourdhui: string): number {
  if (c.genre === 'echeance') return 1
  if (!etat) return 1
  if (montantChange(etat.montantVuCents, c.montantCents)) return 1
  // Les affichages d'avant aujourd'hui : recharger la page ne fait pas vieillir un élément.
  const n = etat.nbAffichages - (etat.vueLe === aujourdhui ? 1 : 0)
  if (n <= 0) return 1
  if (n < 3) return 0.5
  return 0.2
}

export type Note = { impact: number; urgence: number; confiance: number; nouveaute: number; poids: number; score: number }

export function noter(c: Candidat, etat: Etat | undefined, poids: number, aujourdhui: string): Note {
  const impact = impactDe(c)
  const urgence = urgenceDe(c, aujourdhui)
  const nouveaute = nouveauteDe(c, etat, aujourdhui)
  const brut = poids * impact * urgence * c.confiance * nouveaute
  return { impact, urgence, confiance: c.confiance, nouveaute, poids, score: Math.max(brut, c.plancher ?? 0) }
}

/** Les éléments affichés : score ≥ minimum, du plus fort au plus faible ; à égalité, l'échéance la plus proche. */
export function classer<T extends { note: Note; c: Candidat }>(liste: T[], scoreMin = SCORE_MIN, max = MAX_ELEMENTS) {
  const tries = [...liste].sort(
    // À deux décimales près (ce qui est affiché), l'échéance la plus proche passe devant.
    (a, b) => Math.round(b.note.score * 100) - Math.round(a.note.score * 100) || (a.c.date ?? '9999').localeCompare(b.c.date ?? '9999') || b.note.score - a.note.score || a.c.cle.localeCompare(b.c.cle),
  )
  const auDessus = tries.filter((x) => x.note.score >= scoreMin)
  return { affiches: auDessus.slice(0, max), horsDesCinq: auDessus.slice(max), sousLeSeuil: tries.filter((x) => x.note.score < scoreMin) }
}

const v2 = (x: number) => x.toFixed(2).replace('.', ',')
/** Le calcul, en mots (« Voir le calcul »). */
export function calculEnMots(c: Candidat, n: Note, aujourdhui: string): string {
  const morceaux: string[] = []
  if (c.impactFixe != null) morceaux.push(`impact fixe ${v2(n.impact)}`)
  else morceaux.push(`effet ${Math.round(Math.abs(c.effetAnCents ?? 0) / 100).toLocaleString('fr-CA').replace(/\s/g, ' ')} $ sur 12 mois → impact ${v2(n.impact)}`)
  if (c.genre === 'echeance' && c.date) {
    const j = joursEntre(aujourdhui, c.date)
    morceaux.push(`urgence ${v2(n.urgence)} (${j < 0 ? `date dépassée de ${-j} jours` : j === 0 ? 'aujourd’hui' : `${j} jours`})`)
    morceaux.push('nouveauté 1,0 jusqu’à « C’est fait »')
  } else {
    morceaux.push(`urgence ${v2(n.urgence)}${n.urgence === 0.7 ? ' (10 jours après la clôture)' : ' (sans date)'}`)
    morceaux.push(`nouveauté ${v2(n.nouveaute)}`)
  }
  if (n.confiance !== 1) morceaux.push(`confiance ${v2(n.confiance)}`)
  if (n.poids !== 1) morceaux.push(`poids ${v2(n.poids)}`)
  morceaux.push(`score ${v2(n.score)}${c.plancher && n.score === c.plancher ? ` (plancher ${v2(c.plancher)})` : ''}`)
  return morceaux.join(' · ')
}
