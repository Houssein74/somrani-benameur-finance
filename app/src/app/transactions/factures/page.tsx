// Factures et contrats : les documents reçus (factures, polices, comptes de taxes, reçus, travaux) et leurs paiements.
import Link from 'next/link'
import { Retour, Tete, Vide } from '@/components/ui'
import { Kpi, Kpis } from '@/components/analyse'
import { ChoixBien, LienPaiement, Panneau, pct, periode, Statut } from '@/components/documents'
import { bd } from '@/lib/db'
import { ecranFactures, lieuxAAttribuer, taxesSansBien } from '@/lib/documents/factures'
import { dateCourte, montant } from '@/lib/format'
import { Message } from '../../reglages/Message'
import { ajouterTravauxAction, bienAction, lieuAction, lireGardesAction, motifAction, natureAction, policeFaiteAction, retirerTravauxAction } from './actions'

export const dynamic = 'force-dynamic'

const NATURE: Record<string, string> = { reparation: 'Réparation', amelioration: 'Amélioration', a_trancher: 'À trancher' }
const TYPE_POLICE: Record<string, string> = { habitation: 'Habitation', auto: 'Auto', chalet: 'Chalet', autre: 'Autre' }
const m2 = (c: number) => montant(c, { decimales: true })

export default async function Factures({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string; tout?: string }> }) {
  const sp = await searchParams
  const t = bd()
  const e = ecranFactures(t)
  const lieux = lieuxAAttribuer(t)
  const sansBien = taxesSansBien(t)
  const rien = !e.factures.length && !e.polices.length && !e.taxes.length && !e.recus.length && !e.travaux.some((g) => g.lignes.length)
  const aPayer = e.factures.filter((f) => f.statut === 'a_payer' || f.statut === 'en_retard')
  const retard = e.factures.filter((f) => f.statut === 'en_retard')
  const aVenirTaxes = e.taxes.flatMap((c) => c.versements.filter((v) => v.statut !== 'payee').map((v) => ({ ...v, c })))
  const liste = sp.tout ? e.factures : e.factures.slice(0, 25)

  return (
    <>
      <Retour href="/transactions" libelle="Transactions" />
      <div className="topline" style={{ marginTop: -8 }}>
        <span />
        <span className="tx-boutons">
          <Link className="b-btn b-btn--quiet" href="/transactions/amazon">Commandes Amazon</Link>
          <Link className="b-btn" href="/deposer">Déposer une facture</Link>
        </span>
      </div>
      <Tete titre="Factures et contrats" contexte="Documents reçus et leurs paiements. Une facture n’est jamais une dépense : c’est son paiement qui compte, une seule fois." />
      <Message ok={sp.ok} erreur={sp.erreur} />

      {(e.attente.pieces > 0 || e.attente.message) && (
        <div className="b-card doc-alerte">
          <p className="corps" style={{ marginTop: 0 }}>
            {e.attente.pieces > 0 ? `${e.attente.pieces} document${e.attente.pieces > 1 ? 's' : ''} gardé${e.attente.pieces > 1 ? 's' : ''} sans en avoir tiré la facture, la police ou le reçu.` : ''} {e.attente.message}
          </p>
          {e.attente.pieces > 0 && (
            <form action={lireGardesAction}>
              <input type="hidden" name="quoi" value="pieces" />
              <button className="b-btn" type="submit">Les lire avec Claude (quelques cents chacun)</button>
            </form>
          )}
        </div>
      )}

      {lieux.length > 0 && (
        <Panneau titre="À quel bien ?" sous="L’adresse lue sur ces pièces n’est pas encore reliée à un bien. Choisissez une fois : l’adresse n’est pas gardée, seulement son empreinte, et les prochaines pièces du même lieu seront attribuées seules.">
          {lieux.map((l) => (
            <form key={l.empreinte} action={lieuAction} className="doc-form">
              <input type="hidden" name="empreinte" value={l.empreinte} />
              <span className="corps" style={{ flex: '1 1 220px' }}>{l.quoi.join(', ')}</span>
              <ChoixBien biens={e.biens} valeur="" />
              <button className="b-btn b-btn--pri" type="submit">Relier</button>
            </form>
          ))}
        </Panneau>
      )}

      {rien ? (
        <Vide
          icone="transactions"
          titre="Aucune facture ni contrat encore"
          texte="Déposez vos factures (Hydro-Québec, Bell, Cooptel…), vos polices d’assurance, vos comptes de taxes et les reçus importants : Boussole en tire le montant, l’échéance, le bien et le paiement. Le partage depuis Gmail suffit."
          action={<Link className="b-btn b-btn--pri" href="/deposer">Déposer un document</Link>}
        />
      ) : (
        <>
          <Kpis>
            <Kpi titre="À payer" valeur={montant(aPayer.reduce((x, f) => x + f.montantCents, 0))} note={`${aPayer.length} facture${aPayer.length > 1 ? 's' : ''}`} />
            <Kpi titre="Impayées" valeur={String(retard.length)} note="3 jours après l’échéance" ton={retard.length ? 'mauvais' : undefined} />
            <Kpi titre="Taxes à venir" valeur={montant(aVenirTaxes.reduce((x, v) => x + v.montantCents, 0))} note={`${aVenirTaxes.length} versement${aVenirTaxes.length > 1 ? 's' : ''}`} />
            <Kpi titre="Polices" valeur={montant(e.polices.reduce((x, p) => x + (p.primeCents ?? 0), 0))} note="primes par an" />
          </Kpis>

          {e.consommations.filter((c) => c.alerte).map((c) => (
            <div key={c.cle} className="b-card doc-alerte">
              <b>Consommation</b>{' '}
              <span className="corps">
                {c.compteur} : {Math.round(c.alerte!.quantite).toLocaleString('fr-CA')} {c.unite}, +{pct(c.alerte!.hausse)} sur {Math.round(c.alerte!.avant).toLocaleString('fr-CA')} {c.unite} (même période l’an passé, ou moyenne faute d’historique). L’excédent coûte environ {montant(c.alerte!.excedentCents)} par période, {montant(c.alerte!.excedentCents * c.alerte!.parAn)} par an à ce rythme.
              </span>
            </div>
          ))}

          {e.factures.length > 0 && (
            <Panneau titre="Factures" id="factures" sous="Chaque facture est reliée à son paiement : même fournisseur, montant égal (ou un montant d’arrangement connu), entre la date de la facture et 10 jours après l’échéance. Sans paiement 3 jours après l’échéance, elle est « impayée ».">
              <div className="doc-tableau">
                <table className="t">
                  <thead>
                    <tr>
                      <th>Fournisseur</th>
                      <th>Bien</th>
                      <th className="doc-masque-n">Période</th>
                      <th className="doc-masque-n n">Conso.</th>
                      <th className="n">Montant</th>
                      <th>Échéance</th>
                      <th>Statut</th>
                    </tr>
                  </thead>
                  <tbody>
                    {liste.map((f) => (
                      <tr key={f.id} id={f.id}>
                        <td>
                          <details className="doc-details">
                            <summary>{f.fournisseur}{f.genre === 'travaux' ? ' (travaux)' : ''}</summary>
                            {f.description && <span className="note">{f.description}</span>}
                            {f.lignes.length > 0 && (
                              <span className="note">
                                {f.lignes.map((l) => `${l.ligne}${l.membre ? ` (${l.membre})` : ''} ${m2(l.montantCents)}${l.ponctuel ? ' ponctuel' : ''}`).join(' · ')}
                              </span>
                            )}
                            <form action={bienAction} className="doc-form">
                              <input type="hidden" name="genre" value="facture" />
                              <input type="hidden" name="id" value={f.id} />
                              <ChoixBien biens={e.biens} valeur={f.bienId ?? 'famille'} />
                              <button className="b-btn b-btn--quiet" type="submit">Changer le bien</button>
                            </form>
                            {f.documentId && <Link className="note" href={`/deposer/${f.documentId}`}>Voir le document</Link>}
                          </details>
                        </td>
                        <td>{f.aAttribuer ? <span className="b-chip b-chip--watch">à relier</span> : f.bien}</td>
                        <td className="doc-masque-n note">{periode(f.periodeDebut, f.periodeFin)}</td>
                        <td className="doc-masque-n n">{f.consommation != null ? `${Math.round(f.consommation).toLocaleString('fr-CA')} ${f.unite ?? ''}` : '—'}</td>
                        <td className="n">{m2(f.montantCents)}</td>
                        <td className="note">{f.paiement ? <LienPaiement op={f.paiement} texte={`payée ${dateCourte(f.paiement.date)}`} /> : f.echeance ? dateCourte(f.echeance) : '—'}</td>
                        <td><Statut statut={f.statut} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {e.factures.length > liste.length && <p className="note"><Link href="/transactions/factures?tout=1#factures">Voir les {e.factures.length} factures</Link></p>}
              <details className="doc-details" style={{ marginTop: 8 }}>
                <summary className="note">Le texte des paiements de chaque fournisseur</summary>
                <p className="note b-muted">C’est ce texte, sur vos relevés, qui relie une facture à son paiement. Corrigez-le si une facture payée reste « à payer ».</p>
                {e.fournisseurs.map((fo) => (
                  <form key={fo.id} action={motifAction} className="doc-form">
                    <input type="hidden" name="fournisseur" value={fo.id} />
                    <span className="corps" style={{ minWidth: 160 }}>{fo.nom}</span>
                    <input className="inp" name="motif" defaultValue={fo.motifPaiement ?? ''} aria-label={`Texte des paiements de ${fo.nom}`} />
                    <button className="b-btn b-btn--quiet" type="submit">Enregistrer</button>
                  </form>
                ))}
              </details>
            </Panneau>
          )}

          {e.polices.length > 0 && (
            <Panneau titre="Polices d’assurance" id="polices" sous="Rappel 30 jours avant le renouvellement, hausse de prime d’une année à l’autre, prélèvements retrouvés sur 12 mois. Une police n’est jamais une dépense : seuls les prélèvements comptent.">
              <div className="doc-tableau">
                <table className="t">
                  <thead>
                    <tr><th>Contrat</th><th>Bien</th><th className="n">Prime / an</th><th>Renouvellement</th><th className="doc-masque-n">Franchise</th></tr>
                  </thead>
                  <tbody>
                    {e.polices.map((p) => (
                      <tr key={p.id} id={p.id}>
                        <td>
                          <details className="doc-details">
                            <summary>{TYPE_POLICE[p.type]}, {p.assureur}{p.vehicule ? ` (${p.vehicule})` : ''}</summary>
                            {p.protections?.length ? <span className="note">{p.protections.join(' · ')}</span> : null}
                            <span className="note">{p.prelevements.n ? `${p.prelevements.n} prélèvement${p.prelevements.n > 1 ? 's' : ''} sur 12 mois : ${montant(p.prelevements.cents)}` : 'Aucun prélèvement trouvé sur 12 mois à ce nom.'}</span>
                            <form action={bienAction} className="doc-form">
                              <input type="hidden" name="genre" value="police" />
                              <input type="hidden" name="id" value={p.id} />
                              <ChoixBien biens={e.biens} valeur={p.bienId ?? 'famille'} />
                              <button className="b-btn b-btn--quiet" type="submit">Changer le bien</button>
                            </form>
                            {p.documentId && <Link className="note" href={`/deposer/${p.documentId}`}>Voir le document</Link>}
                          </details>
                          {p.hausse && <span className="b-chip b-chip--watch">+{montant(p.hausse)} sur la précédente</span>}
                        </td>
                        <td>{p.aAttribuer ? <span className="b-chip b-chip--watch">à relier</span> : p.bien}</td>
                        <td className="n">{p.primeCents ? montant(p.primeCents) : '—'}</td>
                        <td>
                          {p.renouvellement ? dateCourte(p.renouvellement) : '—'}
                          {p.bientot && (
                            <form action={policeFaiteAction}>
                              <input type="hidden" name="id" value={p.id} />
                              <span className="b-chip b-chip--watch">dans moins de 30 jours</span> <button className="b-btn b-btn--quiet" type="submit">C’est fait</button>
                            </form>
                          )}
                        </td>
                        <td className="doc-masque-n">{p.franchiseCents ? montant(p.franchiseCents) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panneau>
          )}

          {e.lignes.length > 0 && (
            <Panneau titre="Coût par ligne (factures unifiées)" sous="Chaque ligne (Internet, chaque cellulaire) a son historique ; une hausse se repère ligne par ligne, pas seulement au total. Les frais ponctuels (itinérance, appareil) sont à part.">
              <table className="t">
                <thead>
                  <tr><th>Ligne</th><th className="n">Avant</th><th className="n">Dernière</th><th /></tr>
                </thead>
                <tbody>
                  {e.lignes.map((l) => (
                    <tr key={l.cle}>
                      <td>{l.nom}<span className="note b-muted">{l.fournisseur} · {l.points.length} facture{l.points.length > 1 ? 's' : ''}</span></td>
                      <td className="n">{l.points.length > 1 ? m2(l.points[l.points.length - 2].montantCents) : '—'}</td>
                      <td className="n">{m2(l.points[l.points.length - 1].montantCents)}</td>
                      <td>{l.hausse && <span className="b-chip b-chip--watch">+{pct(l.hausse.a / l.hausse.de - 1)}</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panneau>
          )}

          {(e.taxes.length > 0 || sansBien.length > 0) && (
            <Panneau titre="Comptes de taxes" id="taxes" sous="Chaque versement devient une échéance (rappel, trésorerie, appariement, « impayé »). Fiscalité : duplex selon sa part louée ; chalet selon son usage locatif, réglé dans Réglages › Comptes.">
              <table className="t">
                <thead>
                  <tr><th>Bien et taxe</th><th>Versements</th><th className="n">Total</th></tr>
                </thead>
                <tbody>
                  {e.taxes.map((c) => (
                    <tr key={c.id} id={c.id}>
                      <td>
                        {c.bien ?? <span className="b-chip b-chip--watch">à relier</span>}, {c.type} {c.annee}
                        <span className="note b-muted">{c.organisme}</span>
                        {c.hausse != null && <span className="b-chip b-chip--watch">+{pct(c.hausse)} sur {c.annee - 1}</span>}
                        {!c.adresseEmpreinte && !c.bienId && (
                          <form action={bienAction} className="doc-form">
                            <input type="hidden" name="genre" value="compteTaxes" />
                            <input type="hidden" name="id" value={c.id} />
                            <ChoixBien biens={e.biens} famille={false} />
                            <button className="b-btn b-btn--quiet" type="submit">Relier</button>
                          </form>
                        )}
                      </td>
                      <td className="note">
                        {c.versements.map((v) => (
                          <span key={v.id} style={{ display: 'block' }}>
                            {dateCourte(v.date)} · {montant(v.montantCents)} <Statut statut={v.statut} />
                          </span>
                        ))}
                      </td>
                      <td className="n">{montant(c.totalCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {e.evaluations.some((x) => x.role) && (
                <>
                  <h3 className="titre-carte" style={{ marginTop: 14 }}>Évaluation foncière et valeur marchande</h3>
                  <table className="t">
                    <thead>
                      <tr><th>Bien</th><th className="n">Rôle municipal</th><th className="n doc-masque-n">dont terrain</th><th className="n">Valeur marchande</th></tr>
                    </thead>
                    <tbody>
                      {e.evaluations.map((x) => (
                        <tr key={x.bienId}>
                          <td>{x.bien}</td>
                          <td className="n">{x.role ? `${montant(x.role.total)} (${x.role.annee})` : '—'}</td>
                          <td className="n doc-masque-n">{x.role?.terrain ? montant(x.role.terrain) : '—'}</td>
                          <td className="n">{x.marche ? montant(x.marche.cents) : <Link href="/reglages/comptes">à saisir</Link>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="note b-muted">Le rôle municipal est gardé à part : il ne remplace jamais votre valeur marchande dans la valeur nette.{e.taxes.some((c) => c.hausseEval) ? ' Évaluation en hausse de plus de 5 % sur l’an passé : ' + e.taxes.filter((c) => c.hausseEval).map((c) => `${c.bien ?? '?'} +${pct(c.hausseEval!)}`).join(', ') + '.' : ''}</p>
                </>
              )}
            </Panneau>
          )}

          {e.consommations.length > 0 && (
            <div className="doc-g2">
              {e.consommations.map((c) => {
                const der = c.periodes.slice(-6).reverse()
                const haut = Math.max(1, ...der.map((p) => Math.max(p.quantite, p.avant ?? 0)))
                return (
                  <Panneau key={c.cle} titre={`${c.compteur} : ${c.unite} par période`}>
                    <div className="doc-barres" role="img" aria-label={`Consommation de ${c.compteur}, cette année et l’an passé`}>
                      {der.map((p) => (
                        <div className="doc-barre" key={p.fin}>
                          <span>{periode(p.debut, p.fin).replace(/ \d{4}/g, '')}</span>
                          <span className="pistes">
                            {p.avant != null && <i className="avant" style={{ width: `${(p.avant / haut) * 100}%` }} />}
                            <i className={p.avant && p.quantite > p.avant * 1.2 ? 'haut' : ''} style={{ width: `${(p.quantite / haut) * 100}%` }} />
                          </span>
                          <span className="v">{Math.round(p.quantite).toLocaleString('fr-CA')}</span>
                        </div>
                      ))}
                    </div>
                    <div className="doc-leg">
                      <span><i style={{ background: 'var(--line-strong,#b9bec4)' }} />l’an passé (ou moyenne)</span>
                      <span><i style={{ background: 'var(--data)' }} />cette période</span>
                      <span><i style={{ background: 'var(--problem)' }} />+20 % ou plus</span>
                    </div>
                  </Panneau>
                )
              })}
            </div>
          )}

          {e.recus.length > 0 && (
            <Panneau titre="Reçus et garanties" sous="Un reçu s’attache à son opération (montant au cent, quelques jours d’écart) comme pièce justificative.">
              <table className="t">
                <tbody>
                  {e.recus.map((r) => (
                    <tr key={r.id} id={r.id}>
                      <td>{r.marchand}<span className="note b-muted">{r.description}</span></td>
                      <td className="note">{r.date ? dateCourte(r.date) : '—'}</td>
                      <td className="n">{r.montantCents ? m2(r.montantCents) : '—'}</td>
                      <td className="note">
                        {r.finGarantie && <span className={`b-chip ${r.finGarantie < new Date().toISOString().slice(0, 10) ? '' : 'b-chip--good'}`}>garantie jusqu’au {dateCourte(r.finGarantie)}</span>}{' '}
                        {r.operationId ? <LienPaiement op={{ id: r.operationId, date: r.opDate! }} texte="voir l’opération" /> : 'opération pas encore trouvée'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panneau>
          )}
        </>
      )}

      <Panneau
        titre="Registre des travaux"
        id="travaux"
        sous="Par bien. Réparation : une dépense de l’année. Amélioration : ajoutée au coût du bien (utile à la vente du chalet). Ce choix se fait avec votre fiscaliste ; l’app ne le tranche pas. Une toiture se déduit en réparation ou en amortissement (DPA), jamais les deux."
      >
        {e.travaux.map((g) => (
          <div key={g.bienId ?? 'aucun'} style={{ marginBottom: 12 }}>
            <h3 className="titre-carte">
              {g.bien}
              {g.lignes.length > 0 && (
                <span className="note b-muted">
                  {' '}· réparations {montant(g.reparations)} · améliorations {montant(g.ameliorations)}{g.aTrancher ? ` · à trancher ${montant(g.aTrancher)}` : ''}
                  {g.coutFiscal != null && ` · coût fiscal ${montant(g.coutFiscal)}, ${montant(g.coutFiscal + g.ameliorations)} avec les améliorations`}
                </span>
              )}
            </h3>
            {!g.lignes.length && <p className="note b-muted">Aucuns travaux inscrits.</p>}
            {g.lignes.map((x) => (
              <details key={x.id} className="doc-details" id={x.id}>
                <summary>
                  <span className="corps">{dateCourte(x.date)} · {x.description}{x.fournisseur ? ` (${x.fournisseur})` : ''}</span>
                  <b className="b-num">{montant(x.montantCents)}</b>
                  <span className={`b-chip ${x.nature === 'a_trancher' ? 'b-chip--watch' : ''}`}>{NATURE[x.nature]}</span>
                </summary>
                <form action={natureAction} className="doc-form">
                  <input type="hidden" name="id" value={x.id} />
                  <select className="inp" name="nature" defaultValue={x.nature} aria-label="Nature des travaux">
                    {Object.entries(NATURE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                  <input className="inp" name="note" defaultValue={x.note ?? ''} placeholder="Note (avis du fiscaliste…)" aria-label="Note" />
                  <button className="b-btn b-btn--quiet" type="submit">Enregistrer</button>
                </form>
                <form action={bienAction} className="doc-form">
                  <input type="hidden" name="genre" value="travaux" />
                  <input type="hidden" name="id" value={x.id} />
                  <ChoixBien biens={e.biens} valeur={x.bienId} famille={false} />
                  <button className="b-btn b-btn--quiet" type="submit">Changer le bien</button>
                </form>
                <span className="note">
                  {x.operationId ? <LienPaiement op={{ id: x.operationId, date: x.opDate! }} texte={`payés le ${dateCourte(x.opDate!)}`} /> : 'Paiement pas encore trouvé.'}{' '}
                  {!x.documentId && (
                    <form action={retirerTravauxAction} style={{ display: 'inline' }}>
                      <input type="hidden" name="id" value={x.id} />
                      <button className="b-btn b-btn--quiet" type="submit">Retirer</button>
                    </form>
                  )}
                </span>
              </details>
            ))}
          </div>
        ))}
        <details className="doc-details">
          <summary className="note">Ajouter des travaux à la main (sans facture déposée)</summary>
          <form action={ajouterTravauxAction} className="doc-form">
            <label className="note">Bien<ChoixBien biens={e.biens} famille={false} /></label>
            <label className="note">Date<input className="inp" type="date" name="date" required /></label>
            <label className="note">Travaux<input className="inp" name="description" required placeholder="Remplacement des fenêtres" /></label>
            <label className="note">Entreprise<input className="inp" name="fournisseur" /></label>
            <label className="note">Montant ($)<input className="inp" name="montant" inputMode="decimal" required style={{ width: 110 }} /></label>
            <label className="note">
              Nature
              <select className="inp" name="nature" defaultValue="a_trancher">
                {Object.entries(NATURE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <button className="b-btn" type="submit">Ajouter</button>
          </form>
        </details>
      </Panneau>
      <p className="note b-muted">Les montants viennent de vos documents, lus par Claude : pour une pièce importante, ouvrez son document et vérifiez.</p>
    </>
  )
}
