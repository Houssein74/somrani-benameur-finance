import { Ligne, ReponseDuJour, Tete } from '@/components/ui'
import { bd } from '@/lib/db'
import { reponsesPatrimoine, reponseValeurNette } from '@/lib/reponses'

export const dynamic = 'force-dynamic'

/** Le sommaire Patrimoine en deux groupes : ce qui est mesuré, puis une seule porte « Et si… » (le simulateur et ses questions). */
export const GROUPES_PATRIMOINE: [string, [string, string, string][]][] = [
  [
    'Où on en est',
    [
      ['Valeur nette', 'Combien vaut notre patrimoine ?', '/patrimoine/valeur-nette'],
      ['Dettes', 'Quelle dette rembourser en premier ?', '/patrimoine/dettes'],
      ['Placements', 'Nos placements sont-ils trop concentrés ?', '/patrimoine/placements'],
    ],
  ],
  [
    'Et si…',
    [
      ['Simulateur', 'Serons-nous sans dette à la retraite ?', '/patrimoine/simulateur'],
      ['Retraite', 'Aurons-nous assez chaque mois ?', '/patrimoine/simulateur?question=retraite'],
      ['Rentes', 'Quand commencer nos rentes ?', '/patrimoine/simulateur?question=rentes'],
      ['Chalet', 'Garder ou vendre le chalet ?', '/patrimoine/simulateur?question=chalet'],
      ['Renouvellement', 'Quelle offre choisir au renouvellement ?', '/patrimoine/simulateur?question=renouvellement'],
      ['Études', 'Le REEE suffira-t-il pour les études ?', '/patrimoine/simulateur?question=etudes'],
      ['CELI', 'Ouvrir un CELI ou rembourser la marge ?', '/patrimoine/celi'],
    ],
  ],
]

/** Les mêmes questions à plat (compatibilité). */
export const QUESTIONS_PATRIMOINE: [string, string, string | null][] = GROUPES_PATRIMOINE.flatMap(([, l]) => l)

export default function Patrimoine() {
  const t = bd()
  const rep = reponsesPatrimoine(t)
  const titre = reponseValeurNette(t)?.titre ?? 'Ce que vous possédez et devez, et ce qui arriverait si…'
  return (
    <>
      <div className="topline"><span className="note">Patrimoine</span></div>
      <Tete titre={titre} contexte="Où on en est : mesuré sur vos relevés. Et si… : un seul simulateur, ouvert sur la question choisie." />
      {GROUPES_PATRIMOINE.map(([groupe, lignes], i) => (
        <section key={groupe} className="sim-groupe-sommaire" aria-labelledby={`pat-groupe-${i}`}>
          <h2 id={`pat-groupe-${i}`} className="titre-section sim-titre">{groupe}</h2>
          <div className="stack">
            {lignes.map(([ecran, q, href]) => <Ligne key={ecran} sur={ecran} titre={q} href={href} reponse={<ReponseDuJour r={rep[href]} />} />)}
          </div>
        </section>
      ))}
    </>
  )
}
