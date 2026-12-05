import Link from 'next/link'
import { Retour, Tete, Vide } from '@/components/ui'
import { Simulateur } from '@/components/simulateur'
import { bd } from '@/lib/db'
import { construireBase } from '@/lib/simulateur/base'
import { calendrier } from '@/lib/simulateur/moteur'
import { leviersDuLien, preReglages, scenariosEnregistres } from '@/lib/simulateur/scenarios'
import { dateCourte } from '@/lib/format'
import { retirerScenarioAction, scenarioAction } from '../actions'

export const dynamic = 'force-dynamic'

export default async function PageSimulateur({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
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
  const cal = calendrier(b.base)
  const ok = typeof sp.ok === 'string' ? sp.ok : undefined
  const erreur = typeof sp.erreur === 'string' ? sp.erreur : undefined
  return (
    <>
      <Retour href="/patrimoine" libelle="Patrimoine" />
      <Tete
        titre="Serons-nous sans dette à la retraite ?"
        contexte={`Projection mois par mois de ${b.base.debut.slice(0, 4)} à ${b.base.anFin}, à partir de vos 12 derniers mois de relevés, de vos dettes et de vos hypothèses. Changez un levier : tout se recalcule. Montants de retraite en dollars d’aujourd’hui (inflation ${String(b.params.infl).replace('.', ',')} %).`}
      />
      {ok && <p className="ok-msg" role="status">{ok}</p>}
      {erreur && <p className="err-msg" role="alert">{erreur}</p>}
      {b.manques.length > 0 && (
        <div className="b-card" style={{ marginBottom: 16, borderLeft: '3px solid var(--watch)' }}>
          <p className="corps" style={{ marginTop: 0 }}>Pour une projection honnête, il manque :</p>
          <ul className="corps" style={{ margin: 0 }}>{b.manques.map((m) => <li key={m.champ}>{m.texte}</li>)}</ul>
          <p style={{ marginBottom: 0 }}><Link href="/patrimoine/hypotheses">Compléter les hypothèses</Link></p>
        </div>
      )}
      <Simulateur base={b.base} scenarios={[...pre, ...gardes]} initial={initial} enregistrer={scenarioAction} />
      {gardes.length > 0 && (
        <section className="b-card" style={{ marginBottom: 16 }}>
          <h2 className="titre-section">Vos scénarios enregistrés</h2>
          {gardes.map((g) => (
            <form key={g.id} action={retirerScenarioAction} className="b-attendu" style={{ padding: '8px 0', borderTop: '1px solid var(--line)' }}>
              <input type="hidden" name="id" value={g.id} />
              <span>{g.nom} <span className="note b-muted">· {g.creeLe ? dateCourte(g.creeLe) : ''}</span></span>
              <button className="b-btn b-btn--quiet" type="submit">Retirer</button>
            </form>
          ))}
        </section>
      )}
      <p className="note b-muted">
        Le moteur est celui du 29 nov., vérifié contre l’original. Hypothèses (naissance, rentes, rôle de chaque paie) : <Link href="/patrimoine/hypotheses">Hypothèses du simulateur</Link>. {b.base.h.nom} a 65 ans en {cal.anNaissanceH + 65}.
      </p>
    </>
  )
}
