// Mots de l'écran Déposer pour les statuts et les formats.
import { LECTEURS } from '@/lib/ingestion/lecteurs'
import { LECTEUR_CLAUDE } from '@/lib/ingestion/lecteurs/claude'

export const STATUT: Record<string, { mot: string; classe: string; icone: 'check' | 'alerte' | 'horloge' | 'fichier' | 'info' | 'egal' }> = {
  recu: { mot: 'En file', classe: '', icone: 'horloge' },
  en_lecture: { mot: 'Lecture', classe: '', icone: 'fichier' },
  a_verifier: { mot: 'À vérifier', classe: ' is-error', icone: 'alerte' },
  publie: { mot: 'Publié', classe: ' is-done', icone: 'check' },
  reference: { mot: 'Lu et gardé', classe: ' is-done', icone: 'info' },
  non_lu: { mot: 'Gardé, pas encore lu', classe: '', icone: 'info' },
  retire: { mot: 'Retiré', classe: '', icone: 'egal' },
  echec: { mot: 'Erreur', classe: ' is-error', icone: 'alerte' },
}

export const nomLecteur = (id: string | null) => (id === LECTEUR_CLAUDE.id ? LECTEUR_CLAUDE.nom : (LECTEURS.find((l) => l.id === id)?.nom ?? null))
