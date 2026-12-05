import { EcranQuestion } from '@/components/question-page'
import { ChaletSim } from '@/components/questions'

export const dynamic = 'force-dynamic'

export default function PageChaletSim() {
  return (
    <EcranQuestion titre="Garder ou vendre le chalet ?" contexte="Le même moteur, deux scénarios côte à côte : on le garde, ou on le vend (prix, frais, hypothèque, pénalité, impôt sur le gain).">
      {(b, d) => <ChaletSim base={b.base} depart={d} />}
    </EcranQuestion>
  )
}
