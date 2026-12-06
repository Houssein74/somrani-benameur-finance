import { Ligne, ReponseDuJour, Tete } from '@/components/ui'
import { bd } from '@/lib/db'
import { reponsesPatrimoine, reponseValeurNette } from '@/lib/reponses'

export const dynamic = 'force-dynamic'

export const QUESTIONS_PATRIMOINE: [string, string, string | null][] = [
  ['Simulateur', 'Serons-nous sans dette à la retraite ?', '/patrimoine/simulateur'],
  ['Retraite', 'Aurons-nous assez chaque mois ?', '/patrimoine/retraite'],
  ['Renouvellement', 'Quelle offre choisir au renouvellement ?', '/patrimoine/renouvellement'],
  ['Chalet', 'Garder ou vendre le chalet ?', '/patrimoine/chalet'],
  ['CELI', 'Ouvrir un CELI ou rembourser la marge ?', '/patrimoine/celi'],
  ['Études', 'Le REEE suffira-t-il pour les études ?', '/patrimoine/etudes'],
  ['Valeur nette', 'Combien vaut notre patrimoine ?', '/patrimoine/valeur-nette'],
  ['Placements', 'Nos placements sont-ils trop concentrés ?', '/patrimoine/placements'],
  ['Dettes', 'Quelle dette rembourser en premier ?', '/patrimoine/dettes'],
]

export default function Patrimoine() {
  const t = bd()
  const rep = reponsesPatrimoine(t)
  const titre = reponseValeurNette(t)?.titre ?? 'Neuf questions sur ce que vous possédez et devez'
  return (
    <>
      <div className="topline"><span className="note">Patrimoine</span></div>
      <Tete titre={titre} contexte="Neuf questions. Valeur nette et dettes sont mesurées sur vos relevés ; le simulateur et ses questions projettent sur le même moteur." />
      <div className="stack">
        {QUESTIONS_PATRIMOINE.map(([ecran, q, href]) => <Ligne key={ecran} sur={ecran} titre={q} href={href ?? undefined} reponse={href ? <ReponseDuJour r={rep[href]} /> : undefined} note={href ? undefined : 'À venir'} desactivee={!href} />)}
      </div>
    </>
  )
}
