import Link from 'next/link'
import { desc, eq } from 'drizzle-orm'
import { Retour, Vide } from '@/components/ui'
import { Simulateur } from '@/components/simulateur'
import { lireQuestion, pretsRenouvelables } from '@/components/questions-donnees'
import { bd } from '@/lib/db'
import * as s from '@/lib/db/schema'
import { construireBase } from '@/lib/simulateur/base'
import { leviersDuLien, preReglages, scenariosEnregistres } from '@/lib/simulateur/scenarios'
import { retirerScenarioAction, scenarioAction } from '../actions'

export const dynamic = 'force-dynamic'

/** Le solde des REEE, au dernier relevé de chacun, en dollars. */
function soldeReee() {
  const t = bd()
  const cents = t
    .select()
    .from(s.compte)
    .where(eq(s.compte.type, 'reee'))
    .all()
    .reduce((a, c) => a + (t.select().from(s.solde).where(eq(s.solde.compteId, c.id)).orderBy(desc(s.solde.date)).limit(1).get()?.soldeCents ?? 0), 0)
  return cents / 100
}

/**
 * Le simulateur, seule porte des questions « Et si… » : `?question=retraite|rentes|chalet|renouvellement|etudes`
 * met en haut les leviers et la phrase de la question. Les autres paramètres connus règlent des leviers (« ?hAge=60 »).
 */
export default async function PageSimulateur({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const question = lireQuestion(sp.question)
  const b = construireBase(bd())
  if (!b)
    return (
      <>
        <Retour href="/patrimoine" libelle="Patrimoine" />
        <Vide titre="Rien à simuler encore" texte="Le simulateur part de vos 12 derniers mois de relevés." action={<Link className="b-btn b-btn--pri" href="/deposer">Déposer un relevé</Link>} />
      </>
    )
  const pre = preReglages(b)
  const gardes = scenariosEnregistres(bd())
  const initial = leviersDuLien(pre[0].p, sp)
  const ok = typeof sp.ok === 'string' ? sp.ok : undefined
  const erreur = typeof sp.erreur === 'string' ? sp.erreur : undefined
  const aujourdhui = new Date().toISOString().slice(0, 10)
  return (
    <>
      <Retour href="/patrimoine" libelle="Patrimoine" />
      <Simulateur
        key={question ?? 'simulateur'}
        bc={b}
        scenarios={[...pre, ...gardes]}
        initial={initial}
        question={question}
        prets={pretsRenouvelables(b.base, b.dettes, aujourdhui)}
        enfants={b.hypotheses.etudes ?? []}
        reee={question === 'etudes' ? soldeReee() : 0}
        enregistrer={scenarioAction}
        retirer={retirerScenarioAction}
        messages={
          <>
            {ok && <p className="ok-msg" role="status">{ok}</p>}
            {erreur && <p className="err-msg" role="alert">{erreur}</p>}
          </>
        }
      />
    </>
  )
}
