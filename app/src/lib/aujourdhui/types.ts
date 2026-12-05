// Les éléments d'« Aujourd'hui » : chaque détecteur rend des candidats chiffrés ; le classement (score.ts) décide
// lesquels s'affichent. Claude ne fait que reformuler le texte, à partir des mêmes chiffres (redaction.ts).
import type { BD } from '../db'

export const IDS_DETECTEURS = [
  'echeance',
  'revenu_absent',
  'budget_mois_clos',
  'rythme_budget',
  'ecart_habitude',
  'nouveau_marchand',
  'hausse_prix',
  'frais_inhabituels',
  'trajectoire_marge',
  'facture_impayee',
  'consommation',
  'releve_manquant',
  'retour_amazon',
  'abonnement_revient',
  'plan',
  'recommandation',
] as const
export type IdDetecteur = (typeof IDS_DETECTEURS)[number]

/** Échéance : une date à respecter (urgence qui monte, jamais de perte de nouveauté). Les autres : observation ou recommandation. */
export type Genre = 'echeance' | 'observation' | 'recommandation'

export type Action = { libelle: string; href: string }

export type Candidat = {
  detecteur: IdDetecteur
  /** Stable d'un jour à l'autre : porte la nouveauté, les affichages et « C'est fait ». */
  cle: string
  genre: Genre
  titre: string
  /** La phrase du gabarit, toujours juste ; Claude peut la reformuler sans changer un chiffre. */
  texte: string
  /** Le « pourquoi » en mots simples. */
  pourquoi: string
  /** Effet en dollars sur 12 mois (en cents) : donne l'impact. */
  effetAnCents?: number
  /** Impact fixe (relevé manquant : 0,5), à la place de l'effet. */
  impactFixe?: number
  /** 1,0 relevé · 0,85 export · 0,7 capture ou estimation · p statistique sinon. */
  confiance: number
  /** Échéance : la date à respecter. */
  date?: string
  /** Observation : la date depuis laquelle elle est fraîche (fin du mois clos, dépôt manqué) ; urgence 0,7 pendant 10 jours. */
  depuis?: string
  /** Score minimum garanti (budget dépassé de plus de 50 % sur un mois clos : 0,30). */
  plancher?: number
  /** Le montant en cause : s'il change de plus de 20 %, l'élément redevient nouveau. */
  montantCents?: number
  actions: Action[]
  /** Libellé du bouton qui ferme l'élément (« C'est fait », « Pas de relevé ce mois »), s'il y en a un. */
  fermer?: string
  /** Les chiffres que Claude peut utiliser pour rédiger ; rien d'autre ne lui est envoyé. */
  donnees?: Record<string, string | number>
}

export type Contexte = {
  bd: BD
  /** La date du jour (AAAA-MM-JJ, heure de Montréal), ou le lundi rejoué. */
  aujourdhui: string
  /** Multiplicateur du seuil de ce détecteur : 1,5 à chaque « Ne plus me montrer ce genre de chose ». */
  m: number
  /** Résultats partagés entre détecteurs le temps d'une évaluation (budgets, abonnements…). */
  memo?: Map<string, unknown>
}

/** Calcule une fois par évaluation ce que plusieurs détecteurs lisent. */
export function memo<T>(c: Contexte, cle: string, f: () => T): T {
  if (!c.memo) return f()
  if (!c.memo.has(cle)) c.memo.set(cle, f())
  return c.memo.get(cle) as T
}

export type Detecteur = {
  id: IdDetecteur
  nom: string
  /** Le déclencheur par défaut, en mots (écran Détecteurs). */
  seuil: string
  impact: string
  detecter: (c: Contexte) => Candidat[]
}
