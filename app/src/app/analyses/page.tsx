import { Ligne, Tete } from '@/components/ui'

// Option A : l'onglet s'ouvre sur un sommaire de questions. Les réponses du jour arrivent avec les écrans (étape 4).
export const QUESTIONS_ANALYSES: [string, string][] = [
  ['Flux et résultat', 'Où va l’argent ?'],
  ['Réconciliation', 'Les chiffres se tiennent-ils ?'],
  ['Budget', 'Tenons-nous nos budgets ?'],
  ['Plan de redressement', 'Le plan avance-t-il ?'],
  ['Revenus', 'D’où vient l’argent, et est-il arrivé ?'],
  ['Trésorerie 90 jours', 'La marge va-t-elle tenir ?'],
  ['Chalet', 'Le chalet rapporte-t-il ?'],
  ['Duplex', 'Le logement loué rapporte-t-il ?'],
  ['Fiscalité', 'Que faut-il préparer pour les impôts ?'],
]

export default function Analyses() {
  return (
    <>
      <div className="topline"><span className="note">Analyses</span></div>
      <Tete titre="Neuf questions sur l’argent de la famille" contexte="Leurs réponses arrivent à l’étape 4, une fois vos 12 mois rejoués au cent près." />
      <div className="stack">
        {QUESTIONS_ANALYSES.map(([ecran, q]) => <Ligne key={ecran} sur={ecran} titre={q} note="À venir" desactivee />)}
      </div>
    </>
  )
}
