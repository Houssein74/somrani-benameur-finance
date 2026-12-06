import { Retour, Tete } from '@/components/ui'
import { Section } from '@/components/analyse'
import { Message } from '@/app/reglages/Message'
import '@/styles/aujourdhui.css'
import { rejouerAction } from './actions'
import { dernierRapport } from '@/lib/aujourdhui/rejeu'
import { NOM_DETECTEUR } from '@/components/aujourdhui'

const jour = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('fr-CA', { day: 'numeric', month: 'short', year: 'numeric' })
const v2 = (x: number) => x.toFixed(2).replace('.', ',')

export default async function RejeuAujourdhui({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const sp = await searchParams
  const r = dernierRapport()
  const manques = r?.echeances.filter((e) => e.lundisManques.length) ?? []
  const budgetsNonVus = r?.budgets.filter((b) => !b.vuLe) ?? []
  const vides = r?.semaines.filter((s) => !s.affiches.length).length ?? 0
  return (
    <>
      <Retour href="/reglages/detecteurs" libelle="Ce que l’app surveille" />
      <Tete
        titre="Rejeu d’Aujourd’hui"
        contexte="Les 16 détecteurs rejoués chaque lundi des 52 dernières semaines, sur une copie de vos données coupée à cette date. Rien n’est modifié dans l’app. Deux critères : chaque échéance apparaît dans les 5 au moins 14 jours avant, et chaque budget dépassé de plus de 150 % sur un mois clos apparaît au moins une fois."
      />
      <Message ok={sp.ok} erreur={sp.erreur} />
      <form action={rejouerAction} style={{ marginBottom: 16 }}>
        <button className="b-btn b-btn--pri">{r ? 'Rejouer à nouveau' : 'Rejouer les 52 semaines'}</button>
        <span className="note b-muted" style={{ marginLeft: 12 }}>Quelques secondes à une minute.</span>
      </form>

      {!r ? (
        <p className="corps b-muted">Pas encore de rejeu.</p>
      ) : (
        <>
          <Section titre="Critères" sous={`Rejeu du ${jour(r.du)} au ${jour(r.au)}, fait le ${new Date(r.genereLe).toLocaleString('fr-CA')}.`}>
            <div className="b-card">
              <p className="corps" style={{ marginTop: 0 }}>
                <strong>{manques.length ? '✗' : '✓'} Échéances :</strong>{' '}
                {r.echeances.length
                  ? manques.length
                    ? `${manques.length} sur ${r.echeances.length} ne sont pas sorties à temps.`
                    : `les ${r.echeances.length} échéances sont sorties à temps.`
                  : 'aucune échéance dans la période.'}
              </p>
              {manques.map((e) => (
                <p key={e.cle} className="note">
                  {e.titre} ({jour(e.date)}) : absente les lundis {e.lundisManques.map(jour).join(', ')}.
                </p>
              ))}
              <p className="corps">
                <strong>{budgetsNonVus.length ? '✗' : '✓'} Budgets à plus de 150 % :</strong>{' '}
                {r.budgets.length
                  ? budgetsNonVus.length
                    ? `${budgetsNonVus.length} sur ${r.budgets.length} ne sont jamais sortis.`
                    : `les ${r.budgets.length} dépassements sont sortis.`
                  : 'aucun dans la période.'}
              </p>
              {budgetsNonVus.map((b) => (
                <p key={b.cle} className="note">{b.titre} : jamais affiché.</p>
              ))}
              <p className="note b-muted">{vides} semaine{vides > 1 ? 's' : ''} sans rien à signaler.</p>
            </div>
          </Section>

          <Section titre="Semaine par semaine" sous="Ce qui serait sorti chaque lundi, puis les 3 éléments restés juste sous la barre.">
            <div className="b-card">
            {[...r.semaines].reverse().map((s) => (
              <details key={s.lundi} className="auj-semaine">
                <summary>
                  <strong>Lundi {jour(s.lundi)}</strong> · {s.affiches.length ? `${s.affiches.length} élément${s.affiches.length > 1 ? 's' : ''}` : 'rien'}
                  {s.erreurs.length ? ` · ${s.erreurs.length} détecteur${s.erreurs.length > 1 ? 's' : ''} en erreur` : ''}
                </summary>
                <ol className="corps">
                  {s.affiches.map((l) => (
                    <li key={l.id}>
                      {l.titre} <span className="note b-muted">({NOM_DETECTEUR[l.detecteur] ?? l.detecteur}, score {v2(l.score)})</span>
                    </li>
                  ))}
                </ol>
                {!!s.justeSous.length && (
                  <p className="note b-muted">
                    Juste sous la barre : {s.justeSous.map((l) => `${l.titre} (${v2(l.score)})`).join(' · ')}
                  </p>
                )}
                {!!s.erreurs.length && <p className="note">Erreurs : {s.erreurs.join(' · ')}</p>}
              </details>
            ))}
            </div>
          </Section>
        </>
      )}
    </>
  )
}
