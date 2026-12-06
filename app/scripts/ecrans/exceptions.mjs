// Écrans qui débordent encore à 390 px (constat B2 de la revue). Chaque chantier RETIRE ses routes de cette liste
// quand il les corrige ; on n'y ajoute jamais rien. C8 la vide.
export const DEBORDEMENT_TOLERE = [
  '/analyses/tresorerie', // C3
  '/patrimoine/renouvellement', // C5
  '/patrimoine/hypotheses', // C7
  '/reglages/detecteurs', // C4
  '/reglages/systeme', // C8
]
