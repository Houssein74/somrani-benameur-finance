import Link from 'next/link'
import { Retour, Tete, Vide } from '@/components/ui'
import { Barres, FiabiliteMesure, Jauge, moisLong, Section } from '@/components/analyse'
import { lienOperations } from '@/lib/ensemble'
import { budgets } from '@/lib/analyses'
import { dateCourte, montant } from '@/lib/format'
import { budgetAction, budgetsProposesAction } from '../actions'
import { reponseBudget } from '@/lib/reponses'
import { bd } from '@/lib/db'

export const dynamic = 'force-dynamic'

const FREQ: Record<string, string> = { mensuel: 'mensuel', aux_deux_semaines: 'aux deux semaines', hebdomadaire: 'chaque semaine' }

export default async function Budget({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string; modifier?: string }> }) {
  const sp = await searchParams
  const b = budgets()
  if (!b)
    return (
      <>
        <Retour href="/analyses" libelle="Analyses" />
        <Vide titre="Aucune opération encore" texte="Les budgets se suivent dès que vos relevés sont lus." action={<Link className="b-btn b-btn--pri" href="/deposer">Déposer un relevé</Link>} />
      </>
    )
  const totalFixes = b.fixes.reduce((x, f) => x + f.parMois, 0)
  const aModifier = b.lignes.find((l) => l.categorieId === sp.modifier)
  return (
    <>
      <Retour href="/analyses" libelle="Analyses" />
      <Tete sur="Tenons-nous nos budgets ?" titre={reponseBudget(bd())?.titre ?? 'Tenons-nous nos budgets ?'} contexte={`${moisLong(b.periode.fin)} est le dernier mois clos. Budgets au mois (épicerie) et enveloppes annuelles (voyages, magasinage), comptées de janvier à décembre, et seulement depuis leur date de départ l’année où vous les fixez.`} />
      <FiabiliteMesure m={b.mesure} />
      <div className="cote" style={{ marginBottom: 16 }}>
        <Section titre="Vos budgets" sous="La barre noire marque le budget ; pendant le mois, le trait pointillé marque la part du mois écoulée.">
          {b.lignes.length === 0 ? (
            <p className="corps b-muted" style={{ margin: 0 }}>Aucun budget encore. Ajoutez le premier juste en dessous.</p>
          ) : (
            <div className="g-rows">
              {b.lignes.map((l) => (
                <div key={l.categorieId} style={{ display: 'grid', gap: 8 }}>
                  {l.periode === 'an' ? (
                    <>
                      <Jauge
                        nom={<Link href={`/analyses/budget?modifier=${l.categorieId}#budget-form`}>{l.nom}</Link>}
                        depense={l.depenseDepuis ?? l.depense}
                        budget={l.enveloppePeriode ?? l.montant}
                        depasse={l.depasse}
                        note={
                          <>
                            <Link href={lienOperations({ categorie: l.categorieId, du: l.debutPeriode!.slice(0, 7), au: (l.au ?? l.finPeriode!).slice(0, 7) })}>{montant(l.depenseDepuis ?? 0)} dépensés depuis le {dateCourte(l.debutPeriode!)}</Link>
                            {l.projeteAn != null ? ` · à ce rythme, ${montant(l.projeteAn)} sur l’année` : ''}
                          </>
                        }
                      />
                      {/* Audit UI (lot 2) : une ligne par budget ; le détail de l'enveloppe se déplie. */}
                      <details className="b-why budget-detail">
                        <summary>Détail</summary>
                        <p style={{ margin: 0 }}>
                          Budget de {montant(l.montant)} par an.
                          {l.projeteAn == null && ' Le rythme sur l’année se calcule après 30 jours.'}
                          {(l.enveloppePeriode ?? l.montant) !== l.montant && ` Enveloppe jusqu’au ${dateCourte(l.finPeriode!)} : ${montant(l.enveloppePeriode!)}, au prorata des jours.`}
                          {l.repere12Mois != null && ` Repère : ${montant(l.repere12Mois)} sur les 12 derniers mois complets.`}
                        </p>
                      </details>
                    </>
                  ) : (
                    <Jauge nom={<Link href={`/analyses/budget?modifier=${l.categorieId}#budget-form`}>{l.nom}</Link>} depense={l.depense} budget={l.montant} note={<><Link href={lienOperations({ categorie: l.categorieId, mois: b.periode.fin })}>{moisLong(b.periode.fin)}</Link> · {montant(l.montant)} par mois</>} />
                  )}
                  {l.enCours && (
                    <Jauge nom={`${l.nom}, ${moisLong(l.enCours.mois)}`} depense={l.enCours.depense} budget={l.montant} rythme={l.enCours.partDuMois} note={`au ${dateCourte(l.enCours.au)}, ${Math.round(l.enCours.partDuMois * 100)} % du mois écoulé`} />
                  )}
                </div>
              ))}
            </div>
          )}
          <details className="budget-ajout" open={aModifier ? true : undefined}>
          <summary className="b-btn b-btn--sec">{aModifier ? `Changer le budget ${aModifier.nom}` : 'Ajouter ou changer un budget'}</summary>
          <form action={budgetAction} className="b-form-ligne" id="budget-form" style={{ marginTop: 12 }}>
            <label className="note">
              Catégorie
              <select className="inp" name="categorie" defaultValue={aModifier?.categorieId ?? ''} required>
                <option value="" disabled>Choisir</option>
                {b.categories.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
              </select>
            </label>
            <label className="note">
              Montant ($)
              <input className="inp" name="montant" inputMode="decimal" defaultValue={aModifier ? String(aModifier.montant / 100) : ''} required style={{ width: 120 }} />
            </label>
            <label className="note">
              Période
              <select className="inp" name="periode" defaultValue={aModifier?.periode ?? 'mois'}>
                <option value="mois">par mois</option>
                <option value="an">par an (janvier à décembre)</option>
              </select>
            </label>
            <button className="b-btn b-btn--pri" type="submit">{aModifier ? 'Modifier' : 'Ajouter'}</button>
            {aModifier && <button className="b-btn" type="submit" name="retirer" value="1" formNoValidate>Retirer ce budget</button>}
          </form>
          </details>
        </Section>
        <Section titre={`Paiements fixes : ${montant(totalFixes)} par mois`} sous="Les paiements de vos dettes, tels qu’entrés dans Réglages › Comptes. Ils se renégocient plutôt qu’ils ne se surveillent.">
          {b.fixes.length ? (
            <Barres lignes={b.fixes.map((f) => ({ cle: f.compteId, nom: f.nom, cents: f.parMois, lien: lienOperations({ compte: f.compteId }), note: f.frequence && f.frequence !== 'mensuel' ? `${FREQ[f.frequence]}, ramené au mois` : undefined }))} />
          ) : (
            <p className="note b-muted" style={{ margin: 0 }}>Aucun paiement entré. <Link href="/reglages/comptes">Les entrer dans Réglages › Comptes</Link>.</p>
          )}
        </Section>
      </div>
      <Section titre={`Sans budget : ${moisLong(b.periode.fin)} comparé à votre médiane`} sous={b.moisHistorique >= 2 ? `La barre noire marque la médiane des ${b.moisHistorique} mois d’avant. En rouge : plus de 25 % et 50 $ au-dessus.` : 'Pas encore assez de mois d’avant pour une médiane : les montants du mois seulement.'}>
        <div className="g-rows">
          {b.sansBudget.slice(0, 14).map((x) => (
            <Jauge key={x.categorieId} nom={<Link href={`/transactions?categorie=${x.categorieId}&mois=${b.periode.fin}`}>{x.nom}</Link>} depense={x.dernier} budget={b.moisHistorique >= 2 ? x.mediane : 0} depasse={x.auDessus} note={b.moisHistorique >= 2 ? `médiane ${montant(x.mediane)}` : undefined} />
          ))}
        </div>
      </Section>
      {b.propositions.length > 0 && (
        <details className="b-card" id="proposer" style={{ marginTop: 16 }}>
          <summary className="titre-section" style={{ cursor: 'pointer' }}>Proposer des budgets ({b.propositions.length})</summary>
          <p className="note b-muted">Pour chaque catégorie sans budget : votre médiane, au mois, si elle revient presque chaque mois ; sinon ce qu’elle a coûté sur 12 mois. Cochez, changez un montant au besoin, puis enregistrez. Rien n’est enregistré sans votre clic.</p>
          <form action={budgetsProposesAction}>
            <div className="b-table">
              <table>
                <thead><tr><th /><th>Catégorie</th><th className="n">Montant ($)</th><th>Période</th></tr></thead>
                <tbody>
                  {b.propositions.map((x) => (
                    <tr key={x.categorieId}>
                      <td><input type="checkbox" name="cat" value={x.categorieId} aria-label={`Budget pour ${x.nom}`} /></td>
                      <td style={{ whiteSpace: 'normal' }}>{x.nom}<span className="note b-muted" style={{ display: 'block' }}>d’après {x.base}</span></td>
                      <td className="n"><input className="inp" name={`montant-${x.categorieId}`} inputMode="decimal" defaultValue={String(x.montant / 100)} style={{ width: 90, textAlign: 'right' }} aria-label={`Montant pour ${x.nom}`} /></td>
                      <td>
                        <select className="inp" name={`periode-${x.categorieId}`} defaultValue={x.periode} aria-label={`Période pour ${x.nom}`}>
                          <option value="mois">par mois</option>
                          <option value="an">par an</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button className="b-btn b-btn--pri" type="submit" style={{ marginTop: 12 }}>Enregistrer les budgets cochés</button>
          </form>
        </details>
      )}
    </>
  )
}
