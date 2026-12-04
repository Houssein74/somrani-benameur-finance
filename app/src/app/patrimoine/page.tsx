import { Ligne, Tete } from '@/components/ui'

export const QUESTIONS_PATRIMOINE: [string, string][] = [
  ['Simulateur', 'Serons-nous sans dette à la retraite ?'],
  ['Retraite', 'Aurons-nous assez chaque mois ?'],
  ['Renouvellement', 'Quelle offre choisir le 18 déc. ?'],
  ['Chalet', 'Garder ou vendre le chalet ?'],
  ['CELI', 'Ouvrir un CELI ou rembourser la marge ?'],
  ['Études des filles', 'Le REEE suffira-t-il pour Inès et Nour ?'],
  ['Valeur nette', 'Combien vaut notre patrimoine ?'],
  ['Placements', 'Nos placements sont-ils trop concentrés ?'],
  ['Dettes', 'Quelle dette rembourser en premier ?'],
]

export default function Patrimoine() {
  return (
    <>
      <div className="topline"><span className="note">Patrimoine</span></div>
      <Tete titre="Neuf questions sur ce que vous possédez et devez" contexte="Le simulateur et les autres écrans arrivent à l’étape 4." />
      <div className="stack">
        {QUESTIONS_PATRIMOINE.map(([ecran, q]) => <Ligne key={ecran} sur={ecran} titre={q} note="Étape 4" desactivee />)}
      </div>
    </>
  )
}
