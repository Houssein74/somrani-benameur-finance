import { EcranQuestion } from '@/components/question-page'
import { Renouvellement } from '@/components/questions'
import { dateCourte } from '@/lib/format'

export const dynamic = 'force-dynamic'

export default function PageRenouvellement() {
  return (
    <EcranQuestion titre="Quelle offre choisir au renouvellement ?" contexte="Les hypothèques du duplex : paiement, intérêts, solde au bout du terme et effet sur la dette à la retraite, pour chaque offre.">
      {(b, d) => {
        const fin = b.dettes.filter((x) => x.role === 'duplex' && x.finTerme).map((x) => x.finTerme!).sort()[0]
        return <Renouvellement base={b.base} depart={d} terme={fin ? dateCourte(fin) : null} />
      }}
    </EcranQuestion>
  )
}
