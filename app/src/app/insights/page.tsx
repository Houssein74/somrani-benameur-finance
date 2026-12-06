import Link from 'next/link'
import { Retour, Tete } from '@/components/ui'
import { Kpi, Kpis, Section, moisLong } from '@/components/analyse'
import { Message } from '@/app/reglages/Message'
import { GENRE, NOM_DETECTEUR, QUOI, Repere } from '@/components/aujourdhui'
import { ajouterLotRappelsAction, ajouterRappelAction, faitAction, ignorerAction, retirerRappelAction, rouvrirAction } from './actions'
import '@/styles/aujourdhui.css'
import { bd } from '@/lib/db'
import { aujourdhui, enJeu, fermes, ouverts, sensDe, type Element } from '@/lib/aujourdhui/moteur'
import { aujourdhuiLocal } from '@/lib/aujourdhui/dates'
import { depensesCourantes, outilsIa } from '@/lib/aujourdhui/constats'
import { lireLotRappels, rappelsOuverts } from '@/lib/rappels/rappels'
import { dateCourte, montant } from '@/lib/format'

type Onglet = 'cours' | 'recommandation' | 'observation' | 'echeance' | 'faits' | 'ecartes'
const ONGLETS: [Onglet, string][] = [
  ['cours', 'En cours'],
  ['recommandation', 'Recommandations'],
  ['observation', 'Observations'],
  ['echeance', 'Échéances'],
  ['faits', 'Faites'],
  ['ecartes', 'Écartées'],
]

export default async function Insights({ searchParams }: { searchParams: Promise<{ onglet?: string; ok?: string; erreur?: string; rappels?: string }> }) {
  const sp = await searchParams
  const onglet = (ONGLETS.find(([k]) => k === sp.onglet)?.[0] ?? 'cours') as Onglet
  const b = bd()
  const date = aujourdhuiLocal()
  const j = aujourdhui(b, date)
  const affiches = new Set(j.affiches.map((x) => x.id))
  const horsDesCinq = new Set(j.horsDesCinq.map((x) => x.id))
  const tous = ouverts(j).sort((a, b) => Math.abs(b.c.effetAnCents ?? 0) - Math.abs(a.c.effetAnCents ?? 0) || b.note.score - a.note.score)
  // Le même calcul que l'accueil, sur les mêmes éléments ouverts (constat A9).
  const ej = enJeu(tous)
  const faits = fermes(b, 'fait')
  const ecartes = fermes(b, 'ignore')
  const faitsCeMois = faits.filter((d) => (d.faitLe ?? '').slice(0, 7) === date.slice(0, 7)).length
  const liste = onglet === 'cours' ? tous : tous.filter((x) => x.c.genre === onglet)
  const retour = `/insights${onglet !== 'cours' ? `?onglet=${onglet}` : ''}`
  const dc = depensesCourantes(b, date)
  const ia = outilsIa(b)
  const lot = sp.rappels ? lireLotRappels(sp.rappels) : null
  const rappels = rappelsOuverts(b)

  const statut = (x: Element) => (affiches.has(x.id) ? ['dans Aujourd’hui', 'b-chip--good'] : horsDesCinq.has(x.id) ? ['hors des 5', ''] : ['sous le seuil', ''])

  return (
    <>
      <Retour href="/" libelle="Aujourd’hui" />
      <Tete titre="Insights et recommandations" contexte="Tout ce qui est en cours, pas seulement les 5 du jour, trié par impact en dollars. Rien ne disparaît tant que ce n’est ni fait ni écarté." />
      <Message ok={sp.ok} erreur={sp.erreur} />
      <Kpis>
        <Kpi titre="À gagner" valeur={<span data-a-gagner={ej.aGagner}>{montant(ej.aGagner)} / an</span>} note={`économies possibles, ${ej.nbGagner} élément${ej.nbGagner > 1 ? 's' : ''}`} />
        <Kpi titre="À payer bientôt" valeur={montant(ej.aPayer)} note={ej.nbPayer ? `${ej.nbPayer} facture${ej.nbPayer > 1 ? 's' : ''} ou rappel${ej.nbPayer > 1 ? 's' : ''} : pas une économie` : 'rien à payer'} />
        <Kpi titre="Faites ce mois-ci" valeur={faitsCeMois} ton={faitsCeMois ? 'bon' : undefined} />
      </Kpis>

      <nav className="auj-onglets" aria-label="Filtrer">
        {ONGLETS.map(([k, nom]) => (
          <Link key={k} href={k === 'cours' ? '/insights' : `/insights?onglet=${k}`} aria-current={onglet === k ? 'page' : undefined}>
            {nom}
            {k === 'cours' ? ` (${tous.length})` : k === 'faits' ? ` (${faits.length})` : k === 'ecartes' ? ` (${ecartes.length})` : ''}
          </Link>
        ))}
      </nav>

      {onglet === 'faits' || onglet === 'ecartes' ? (
        <div className="b-card">
          {(onglet === 'faits' ? faits : ecartes).length === 0 && <p className="note b-muted" style={{ margin: 0 }}>Rien pour l’instant.</p>}
          {(onglet === 'faits' ? faits : ecartes).map((d) => (
            <div className="auj-ligne" key={d.id}>
              <span>
                <span className="titre-carte" style={{ display: 'block' }}>{d.titre}</span>
                <span className="note b-muted">{NOM_DETECTEUR[d.detecteur] ?? d.detecteur} · {onglet === 'faits' ? 'fait' : 'écarté'} le {d.faitLe ? dateCourte(d.faitLe) : '—'}</span>
              </span>
              <form action={rouvrirAction}>
                <input type="hidden" name="id" value={d.id} />
                <input type="hidden" name="retour" value={retour} />
                <button className="b-btn b-btn--sec">Rouvrir</button>
              </form>
            </div>
          ))}
        </div>
      ) : (
        <div className="b-card tw">
          {liste.length === 0 ? (
            <p className="note b-muted" style={{ margin: 0 }}>Rien dans cette liste aujourd’hui.</p>
          ) : (
            <table className="auj-table">
              <thead>
                <tr>
                  <th className="cache-n">Type</th>
                  <th>Élément</th>
                  <th className="n">Montant</th>
                  <th className="cache-n">Statut</th>
                </tr>
              </thead>
              <tbody>
                {liste.map((x) => {
                  const [st, ton] = statut(x)
                  return (
                    <tr key={x.id}>
                      <td className="cache-n note">{GENRE[x.c.genre]}</td>
                      <td>
                        <details>
                          <summary>
                            <span className="titre-carte">{x.c.titre}</span>
                          </summary>
                          <p className="corps" style={{ margin: '0 0 8px' }}>{x.texte}</p>
                          <Repere e={x} aujourdhui={date} />
                          <details className="b-why">
                            <summary>Pourquoi ?</summary>
                            <p style={{ margin: 0 }}>{x.c.pourquoi}</p>
                            <details className="b-why calc">
                              <summary>Voir le calcul</summary>
                              <p style={{ margin: 0 }}>Détecteur « {NOM_DETECTEUR[x.c.detecteur]} » · {x.calcul}.</p>
                            </details>
                          </details>
                          <div className="b-actions">
                            {x.c.actions.map((a) => (
                              <Link key={a.href} className="b-btn b-btn--sec" href={a.href}>{a.libelle}</Link>
                            ))}
                            {x.c.fermer && (
                              <form action={faitAction}>
                                <input type="hidden" name="id" value={x.id} />
                                <input type="hidden" name="retour" value={retour} />
                                <button className="b-btn b-btn--quiet">{x.c.fermer}</button>
                              </form>
                            )}
                            <form action={ignorerAction}>
                              <input type="hidden" name="id" value={x.id} />
                              <input type="hidden" name="retour" value={retour} />
                              <button className="b-btn b-btn--quiet">Ne plus me montrer ce genre de chose</button>
                            </form>
                          </div>
                        </details>
                      </td>
                      <td className="n b-num">
                        {x.c.effetAnCents ? montant(Math.abs(x.c.effetAnCents)) : '—'}
                        {!!x.c.effetAnCents && <span className="note b-muted" style={{ display: 'block' }}>{QUOI[sensDe(x.c)]}</span>}
                      </td>
                      <td className="cache-n">
                        <span className={`b-chip ${ton}`}>{st}</span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {onglet === 'cours' && dc && (
        <Section titre="Constats" sous={`${moisLong(dc.periode.debut)} à ${moisLong(dc.periode.fin)} : des chiffres à connaître, sans alerte.`}>
          <div className="b-card">
            <div className="auj-ligne">
              <span>
                <span className="titre-carte" style={{ display: 'block' }}>
                  Dépenses courantes : {montant(dc.courantes)} sur {dc.moisMesures} mois, {montant(dc.parMois)} par mois
                </span>
                <span className="note b-muted" data-total-depenses={dc.total}>
                  Toutes les dépenses ({montant(dc.total)}, comme dans Vue d’ensemble), moins les intérêts ({montant(dc.interets)}), les voyages ({montant(dc.voyages)}) et {dc.ponctuels.length} gros achat{dc.ponctuels.length > 1 ? 's' : ''} ponctuel{dc.ponctuels.length > 1 ? 's' : ''} de 1 000 $ et plus ({montant(dc.ponctuels.reduce((t, x) => t + x.cents, 0))}){dc.ponctuels.length ? ` : ${dc.ponctuels.slice(0, 4).map((x) => `${x.nom} ${montant(x.cents)}`).join(', ')}${dc.ponctuels.length > 4 ? '…' : ''}` : ''}.
                </span>
              </span>
            </div>
            {ia.liste.length > 0 && (
              <div className="auj-ligne">
                <span>
                  <span className="titre-carte" style={{ display: 'block' }}>Outils d’IA et logiciels : {montant(ia.parAn)} par an</span>
                  <span className="note b-muted">{ia.liste.map((a) => a.nom).join(', ')}. Usage personnel : ce ne sont pas des dépenses déductibles.</span>
                </span>
                <Link className="b-btn b-btn--sec" href="/transactions/abonnements">Abonnements</Link>
              </div>
            )}
          </div>
        </Section>
      )}

      <Section titre="Rappels" sous="Une date à ne pas manquer : elle apparaît dans Aujourd’hui 30 jours avant, et y reste jusqu’à « C’est fait ».">
        {lot && (
          <div className="b-card" style={{ marginBottom: 12 }}>
            <p className="corps" style={{ marginTop: 0 }}>Ce lien propose {lot.length} rappel{lot.length > 1 ? 's' : ''} ; rien n’est enregistré avant votre clic :</p>
            <ul className="corps">
              {lot.map((r) => (
                <li key={r.titre + r.date}>
                  {r.titre}, le {dateCourte(r.date)}{r.montantCents ? `, ${montant(r.montantCents)} en jeu` : ''}{r.note ? ` (${r.note})` : ''}
                </li>
              ))}
            </ul>
            <form action={ajouterLotRappelsAction}>
              <input type="hidden" name="lot" value={sp.rappels} />
              <input type="hidden" name="retour" value="/insights" />
              <button className="b-btn b-btn--pri">Ajouter ces rappels</button>
            </form>
          </div>
        )}
        <div className="b-card">
          {rappels.map((r) => (
            <div className="auj-ligne" key={r.id}>
              <span>
                <span className="titre-carte" style={{ display: 'block' }}>{r.titre}</span>
                <span className="note b-muted">
                  {dateCourte(r.date)}{r.montantCents ? ` · ${montant(r.montantCents)} en jeu` : ''}{r.note ? ` · ${r.note}` : ''}
                </span>
              </span>
              <form action={retirerRappelAction}>
                <input type="hidden" name="id" value={r.id} />
                <input type="hidden" name="retour" value="/insights" />
                <button className="b-btn b-btn--quiet">Retirer</button>
              </form>
            </div>
          ))}
          <form action={ajouterRappelAction} className="auj-form" style={{ marginTop: rappels.length ? 12 : 0 }}>
            <input type="hidden" name="retour" value="/insights" />
            <label>
              Rappel
              <input className="inp" name="titre" required maxLength={120} placeholder="Cotisation REEE" />
            </label>
            <label>
              Date
              <input className="inp" name="date" type="date" required min="1950-01-01" max="2099-12-31" />
            </label>
            <label>
              Montant en jeu ($, facultatif)
              <input className="inp" name="montant" inputMode="decimal" />
            </label>
            <label>
              Note (facultatif)
              <input className="inp" name="note" maxLength={300} />
            </label>
            <button className="b-btn b-btn--pri">Ajouter</button>
          </form>
        </div>
      </Section>
    </>
  )
}
