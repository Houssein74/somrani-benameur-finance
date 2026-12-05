// Types communs de l'ingestion : ce que les lecteurs reçoivent (pages de mots positionnés, lignes de tableur)
// et ce qu'ils rendent (un relevé lu, compte par compte). Montants en cents, dates ISO.

/** Un mot sur une page PDF, coordonnées en points depuis le coin haut gauche. */
export type Mot = { t: string; x0: number; x1: number; y: number }
export type Page = { n: number; largeur: number; hauteur: number; mots: Mot[] }
/** Une ligne de texte : mots triés de gauche à droite, à la même hauteur. */
export type Ligne = { y: number; page: number; mots: Mot[]; texte: string }

export const TYPES_COMPTE_LU = ['cheques', 'epargne', 'carte', 'marge', 'hypotheque', 'pret', 'reer', 'celi', 'reee', 'cri', 'courtage', 'rente'] as const
export type TypeCompteLu = (typeof TYPES_COMPTE_LU)[number]

export type OperationLue = {
  dateOperation: string
  dateInscription?: string
  description: string
  /** Nom du marchand seul, quand le relevé le sépare de la ville (cartes). */
  marchand?: string
  montantCents: number // négatif = sortie du compte
  carte4?: string
  deviseOrigine?: string
  montantOrigineCents?: number
}

export type CompteLu = {
  derniers4: string
  type: TypeCompteLu
  libelle: string // ce que dit le relevé, ex. « CHEQUES/ EMPLOYES/RET. BNC »
  periode: { debut: string; fin: string }
  soldeOuvertureCents: number | null // null : le document n'en donne pas (export)
  soldeClotureCents: number | null
  operations: OperationLue[]
}

export type ReleveLu = {
  lecteur: string // identifiant du lecteur, ex. « bn-bancaire »
  institution: string // « BN », « RBC »
  // « placement » : valeur des comptes à une date, sans opérations ; « capture » : opérations vues dans une
  // capture d'écran ; « reference » : rien à publier (retraite, avis, rapport de crédit).
  typeDocument: 'releve_compte' | 'releve_carte' | 'releve_pret' | 'export' | 'placement' | 'capture' | 'reference'
  dateReleve: string
  comptes: CompteLu[]
  avertissements: string[]
  /** Lecture par Claude : une phrase sur le document, et ce qu'il dit d'utile qui n'est pas un compte. */
  resume?: string
  faits?: { libelle: string; valeur: string }[]
}

export type Contenu =
  | { genre: 'pdf'; pages: Page[] }
  | { genre: 'tableur'; feuilles: { nom: string; lignes: string[][] }[] }
  | { genre: 'image' }
  | { genre: 'inconnu' }

export type Lecteur = {
  id: string
  nom: string // pour l'écran : « Banque Nationale, compte bancaire »
  reconnait: (c: Contenu) => boolean
  lire: (c: Contenu) => ReleveLu
}

export class ErreurLecture extends Error {}
