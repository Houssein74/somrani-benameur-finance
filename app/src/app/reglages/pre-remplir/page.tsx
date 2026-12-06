import Link from 'next/link'
import { Retour, Tete } from '@/components/ui'
import { bd } from '@/lib/db'
import { dateCourte, montant } from '@/lib/format'
import { apercu, lirePreRemplir } from '@/lib/pre-remplir'
import { libelleStatut } from '@/lib/mesures'
import { preRemplirAction } from './actions'

export const dynamic = 'force-dynamic'

const FREQ: Record<string, string> = { mensuel: 'par mois', aux_deux_semaines: 'aux deux semaines', hebdomadaire: 'chaque semaine' }

export default async function PreRemplir({ searchParams }: { searchParams: Promise<{ d?: string; ok?: string; erreur?: string }> }) {
  const sp = await searchParams
  let lien: ReturnType<typeof lirePreRemplir> | null = null
  let erreur = sp.erreur ?? null
  if (sp.d)
    try {
      lien = lirePreRemplir(sp.d)
    } catch (e) {
      erreur = e instanceof Error ? e.message : 'Ce lien est illisible.'
    }
  const a = lien ? apercu(bd(), lien) : null
  const rien = a && !a.champs.length && !a.dettes.some((x) => x.comptes.length) && !(a.mesures?.budgets.length || a.mesures?.abonnements.some((x) => x.trouves.length) || a.mesures?.marchands.some((x) => x.trouves.length)) && !a.rappels.some((x) => !x.deja)
  return (
    <>
      <Retour href="/reglages" libelle="Réglages" />
      <Tete titre="Ce que l’on sait déjà" contexte="Un lien reçu dans la conversation pose d’un coup ce qui est déjà connu : rien n’est enregistré avant votre clic, et tout passe par le journal (Réglages › Système), donc tout s’annule." />
      {sp.ok && <p className="ok-msg" role="status">{sp.ok}</p>}
      {erreur && <p className="err-msg" role="alert">{erreur}</p>}
      {!sp.d && !sp.ok && <p className="corps b-muted">Ouvrez le lien reçu dans la conversation : il arrive ici avec son contenu.</p>}
      {a && (
        <div className="stack">
          {a.champs.length > 0 && (
            <section className="b-card">
              <h2 className="titre-section">Hypothèses du simulateur</h2>
              <div className="b-table"><table><thead><tr><th>Quoi</th><th>Avant</th><th>Après</th></tr></thead><tbody>
                {a.champs.map((c) => <tr key={c.nom}><td>{c.nom}</td><td className="b-muted">{c.avant}</td><td>{c.apres}</td></tr>)}
              </tbody></table></div>
            </section>
          )}
          {a.dettes.length > 0 && (
            <section className="b-card">
              <h2 className="titre-section">Conditions des dettes</h2>
              <ul className="corps" style={{ margin: 0 }}>
                {a.dettes.map(({ d, comptes }, i) => (
                  <li key={i}>
                    {comptes.length ? comptes.map((c) => c.nom).join(', ') : <span className="b-muted">« {d.compte} » : aucun compte trouvé, ignoré</span>}
                    {comptes.length > 0 && ` : ${[d.taux != null && `taux ${String(d.taux).replace('.', ',')} %`, d.paiement != null && `paiement ${montant(Math.round(d.paiement * 100), { decimales: true })} ${FREQ[d.frequence ?? 'mensuel']}`, d.finTerme && `fin du terme ${dateCourte(d.finTerme)}`].filter(Boolean).join(', ')}`}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {a.mesures && a.mesures.budgets.length > 0 && (
            <section className="b-card">
              <h2 className="titre-section">Budgets</h2>
              <ul className="corps" style={{ margin: 0 }}>
                {a.mesures.budgets.map((b) => (
                  <li key={b.categorieId}>{b.nom} : {montant(b.montantCents)} {b.periode === 'mois' ? 'par mois' : 'sur 12 mois'}{b.avant ? <span className="b-muted"> (avant : {montant(b.avant.montantCents)} {b.avant.periode === 'mois' ? 'par mois' : 'sur 12 mois'})</span> : null}</li>
                ))}
              </ul>
            </section>
          )}
          {a.mesures && a.mesures.abonnements.length > 0 && (
            <section className="b-card">
              <h2 className="titre-section">Abonnements</h2>
              <ul className="corps" style={{ margin: 0 }}>
                {a.mesures.abonnements.map((x) => (
                  <li key={x.nom}>
                    {x.trouves.length ? x.trouves.map((t) => `${t.nom}${t.parAnCents ? ` (${montant(t.parAnCents)} par an)` : ''}`).join(', ') : <span className="b-muted">« {x.nom} » : introuvable dans vos relevés, ignoré</span>}
                    {x.trouves.length > 0 && ` : ${libelleStatut(x.statut)}`}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {a.mesures && a.mesures.marchands.length > 0 && (
            <section className="b-card">
              <h2 className="titre-section">Catégorie de marchands</h2>
              <ul className="corps" style={{ margin: 0 }}>
                {a.mesures.marchands.map((x) => (
                  <li key={x.nom}>
                    {x.trouves.length ? x.trouves.map((t) => `${t.nom} (${t.n} opération${t.n > 1 ? 's' : ''}, ${montant(t.cents, { signe: true })})`).join(', ') : <span className="b-muted">« {x.nom} » : introuvable dans vos relevés, ignoré</span>}
                    {x.trouves.length > 0 && ` → ${x.categorie}`}
                  </li>
                ))}
              </ul>
              <p className="note b-muted">Un crédit dans une catégorie de dépense la réduit (remboursement) : il ne compte pas comme un revenu.</p>
            </section>
          )}
          {a.rappels.length > 0 && (
            <section className="b-card">
              <h2 className="titre-section">Rappels</h2>
              <ul className="corps" style={{ margin: 0 }}>
                {a.rappels.map(({ r, deja }) => <li key={r.titre}>{dateCourte(r.date)} : {r.titre}{r.note ? <span className="b-muted"> ({r.note})</span> : null}{deja ? <span className="b-muted"> (déjà là)</span> : null}</li>)}
              </ul>
            </section>
          )}
          {rien ? (
            <p className="corps">Tout est déjà en place : il n’y a rien à enregistrer.</p>
          ) : (
            <form action={preRemplirAction} style={{ display: 'flex', gap: 8 }}>
              <input type="hidden" name="d" value={sp.d} />
              <button className="b-btn b-btn--pri" type="submit">Tout enregistrer</button>
              <Link className="b-btn" href="/reglages">Annuler</Link>
            </form>
          )}
        </div>
      )}
    </>
  )
}
