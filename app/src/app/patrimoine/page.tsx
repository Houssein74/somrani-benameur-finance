import { Ligne, ReponseDuJour, Tete } from '@/components/ui'
import { bd } from '@/lib/db'
import { reponsesPatrimoine, reponseValeurNette } from '@/lib/reponses'
import { GROUPES_PATRIMOINE } from '@/components/sommaires'

export const dynamic = 'force-dynamic'

// Le sommaire Patrimoine en deux groupes : la liste vit dans components/sommaires.ts, lue aussi par la navigation.
export default function Patrimoine() {
  const t = bd()
  const rep = reponsesPatrimoine(t)
  const titre = reponseValeurNette(t)?.titre ?? 'Ce que vous possédez et devez, et ce qui arriverait si…'
  return (
    <>
      <div className="topline"><span className="note">Patrimoine</span></div>
      <Tete titre={titre} contexte="Où on en est : mesuré sur vos relevés. Et si… : un seul simulateur, ouvert sur la question choisie." />
      {GROUPES_PATRIMOINE.map(([groupe, lignes], i) => (
        <section key={groupe} className="groupe-sommaire" aria-labelledby={`pat-groupe-${i}`}>
          <h2 id={`pat-groupe-${i}`} className="titre-section groupe-sommaire-titre">{groupe}</h2>
          <div className="stack">
            {lignes.map(([ecran, q, href]) => <Ligne key={ecran} sur={ecran} titre={q} href={href} reponse={<ReponseDuJour r={rep[href]} />} />)}
          </div>
        </section>
      ))}
    </>
  )
}
