// Mots de l'écran Déposer pour les statuts et les formats.
import { LECTEURS } from '@/lib/ingestion/lecteurs'

export const STATUT: Record<string, { mot: string; classe: string; icone: 'check' | 'alerte' | 'horloge' | 'fichier' | 'info' | 'egal' }> = {
  recu: { mot: 'En file', classe: '', icone: 'horloge' },
  en_lecture: { mot: 'Lecture', classe: '', icone: 'fichier' },
  a_verifier: { mot: 'À vérifier', classe: ' is-error', icone: 'alerte' },
  publie: { mot: 'Publié', classe: ' is-done', icone: 'check' },
  non_lu: { mot: 'Gardé, pas encore lu', classe: '', icone: 'info' },
  retire: { mot: 'Retiré', classe: '', icone: 'egal' },
  echec: { mot: 'Erreur', classe: ' is-error', icone: 'alerte' },
}

export const nomLecteur = (id: string | null) => LECTEURS.find((l) => l.id === id)?.nom ?? null
