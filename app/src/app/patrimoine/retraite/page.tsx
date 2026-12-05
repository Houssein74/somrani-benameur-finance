import { EcranQuestion } from '@/components/question-page'
import { Retraite } from '@/components/questions'

export const dynamic = 'force-dynamic'

export default function PageRetraite() {
  return (
    <EcranQuestion titre="Aurons-nous assez chaque mois ?" contexte="La première année où vous êtes tous deux retraités, source par source, en dollars d’aujourd’hui. Les mêmes réglages que le simulateur ; les âges de départ se changent ici.">
      {(b, d) => <Retraite base={b.base} depart={d} />}
    </EcranQuestion>
  )
}
