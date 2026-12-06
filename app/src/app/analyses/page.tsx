import { Ligne, ReponseDuJour, Tete } from '@/components/ui'
import { bd } from '@/lib/db'
import { reponsesAnalyses, reponseFlux } from '@/lib/reponses'
import { SOMMAIRE_ANALYSES } from '@/components/sommaires'

export const dynamic = 'force-dynamic'

// Option A : l'onglet s'ouvre sur un sommaire de questions ; chacune mène à son écran. La liste vit dans components/sommaires.ts.
export default function Analyses() {
  const t = bd()
  const rep = reponsesAnalyses(t)
  // Le titre du sommaire est une conclusion : celle du flux, la question la plus large.
  const titre = reponseFlux(t)?.titre ?? 'Huit questions sur l’argent de la famille'
  return (
    <>
      <div className="topline"><span className="note">Analyses</span></div>
      <Tete titre={titre} contexte="Huit questions, mesurées sur vos relevés, avec les mêmes règles de calcul partout." />
      <div className="stack">
        {SOMMAIRE_ANALYSES.map(([ecran, q, href]) => <Ligne key={ecran} sur={ecran} titre={q} href={href} reponse={<ReponseDuJour r={rep[href]} />} />)}
      </div>
    </>
  )
}
