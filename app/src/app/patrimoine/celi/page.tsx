import { EcranQuestion } from '@/components/question-page'
import { Celi } from '@/components/questions'

export const dynamic = 'force-dynamic'

export default function PageCeli() {
  return (
    <EcranQuestion titre="Ouvrir un CELI ou rembourser la marge ?" contexte="Le même montant chaque mois, sur la marge ou dans un CELI, jusqu’à la retraite.">
      {(b, d) => <Celi base={b.base} depart={d} />}
    </EcranQuestion>
  )
}
