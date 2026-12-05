import { desc, eq } from 'drizzle-orm'
import { EcranQuestion } from '@/components/question-page'
import { Etudes } from '@/components/questions'
import { bd } from '@/lib/db'
import * as s from '@/lib/db/schema'
import { calendrier } from '@/lib/simulateur/moteur'

export const dynamic = 'force-dynamic'

/** Le solde des REEE, au dernier relevé de chacun. */
function soldeReee() {
  return bd()
    .select()
    .from(s.compte)
    .where(eq(s.compte.type, 'reee'))
    .all()
    .reduce((a, c) => a + (bd().select().from(s.solde).where(eq(s.solde.compteId, c.id)).orderBy(desc(s.solde.date)).limit(1).get()?.soldeCents ?? 0), 0)
}

export default function PageEtudes() {
  return (
    <EcranQuestion titre="Le REEE suffira-t-il pour les études ?" contexte="Le coût des études année par année, et jusqu’où le REEE le paie.">
      {(b) => <Etudes enfants={b.hypotheses.etudes ?? []} reee={soldeReee() / 100} an0={calendrier(b.base).anDebut} />}
    </EcranQuestion>
  )
}
