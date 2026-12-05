// Fiscalité : ce qui sert à la déclaration d'une année, et son export (classeur Excel + pièces).
import Link from 'next/link'
import { Retour, Tete, Vide } from '@/components/ui'
import { Kpi, Kpis, Rangees } from '@/components/analyse'
import { Panneau } from '@/components/documents'
import { bd } from '@/lib/db'
import { dossierFiscal } from '@/lib/documents/fiscalite'
import { montant } from '@/lib/format'
import { Message } from '../../reglages/Message'
import { droitsReerAction } from './actions'

export const dynamic = 'force-dynamic'

export default async function Fiscalite({ searchParams }: { searchParams: Promise<{ annee?: string; ok?: string; erreur?: string }> }) {
  const sp = await searchParams
  const t = bd()
  const maintenant = new Date()
  // Par défaut, l'année à déclarer : l'an passé jusqu'en juin, puis l'année en cours.
  const defaut = maintenant.getMonth() < 6 ? maintenant.getFullYear() - 1 : maintenant.getFullYear()
  const demande = Number(sp.annee)
  const annee = Number.isInteger(demande) && demande > 2000 ? demande : defaut
  const d = dossierFiscal(t, annee)
  const annees = [...new Set([annee, ...d.annees])].sort((a, b) => b - a)
  const vide = !d.locatifs.length && !d.revenus.length && !d.etiquettes.some((e) => e.n)

  return (
    <>
      <Retour href="/analyses" libelle="Analyses" />
      <div className="topline" style={{ marginTop: -8 }}>
        <form method="get" className="tx-boutons">
          <select className="inp" name="annee" defaultValue={String(annee)} aria-label="Année">
            {annees.map((a) => <option key={a} value={a}>Année {a}</option>)}
          </select>
          <button className="b-btn b-btn--quiet" type="submit">Voir</button>
        </form>
        <a className="b-btn b-btn--pri" href={`/analyses/fiscalite/export?annee=${annee}`} download>Exporter le dossier {annee}</a>
      </div>
      <Tete titre="Que faut-il préparer pour les impôts ?" contexte={`Année ${annee} · tout ce qui sert à la déclaration, avec ses pièces. Boussole ne remplit aucun formulaire et ne donne pas d’avis fiscal : elle rassemble les chiffres pour vous ou votre fiscaliste.`} />
      <Message ok={sp.ok} erreur={sp.erreur} />

      {d.alerteChalet && (
        <div className={`b-card doc-alerte ${d.alerteChalet.niveau === 'depasse' ? 'is-mauvais' : ''}`}>
          <b>Chalet : {montant(d.alerteChalet.revenus12Mois)} de revenus sur 12 mois.</b>{' '}
          <span className="corps">
            {d.alerteChalet.niveau === 'depasse' ? 'C’est au-delà de 30 000 $ sur quatre trimestres :' : 'C’est près de 30 000 $ sur quatre trimestres :'} au-delà, la location directe demande de percevoir la TPS et la TVQ. Rappels : taxe sur l’hébergement de 3,5 %, numéro CITQ, assurance commerciale. À confirmer avec votre fiscaliste.
          </span>
        </div>
      )}

      {vide ? (
        <Vide titre={`Rien encore pour ${annee}`} texte="La fiscalité se remplit avec vos relevés (loyer, location du chalet, YouTube), les biens donnés aux opérations et les étiquettes fiscales posées dans Transactions." action={<Link className="b-btn b-btn--pri" href="/transactions">Ouvrir Transactions</Link>} />
      ) : (
        <>
          <Kpis>
            {d.locatifs.map((l) => (
              <Kpi key={l.bienId} titre={`Locatif : ${l.nom.toLowerCase()}`} valeur={montant(l.revenus - (l.totalDeductible ?? 0), { signe: true })} note={l.totalDeductible != null ? 'revenus moins dépenses déductibles' : 'part déductible à régler'} />
            ))}
            {d.etiquettes.filter((e) => e.n).slice(0, 2).map((e) => <Kpi key={e.id} titre={e.nom} valeur={montant(e.cents)} note={`${e.n} opération${e.n > 1 ? 's' : ''}`} />)}
          </Kpis>

          {d.locatifs.map((l) => (
            <Panneau key={l.bienId} titre={`Revenus locatifs : ${l.nom.toLowerCase()}`} sous={`T776 · TP-128. ${l.partNote}. Seuls les montants payés comptent ; le capital d’un prêt jamais, ses intérêts oui.`}>
              <Rangees
                lignes={[
                  ...l.revenusParSource.slice(0, 6).map((r, i) => ({ cle: `r${i}`, gauche: r.nom, droite: montant(r.cents) })),
                  { cle: 'rt', gauche: <b>Revenus</b>, droite: <b>{montant(l.revenus)}</b> },
                  ...l.depenses.map((x, i) => ({ cle: `d${i}`, gauche: x.categorie, droite: x.deductible != null ? `${montant(x.deductible)} sur ${montant(x.brut)}` : montant(x.brut) })),
                ]}
                total={l.totalDeductible != null ? l.revenus - l.totalDeductible : undefined}
                libelleTotal="Revenu net avant amortissement"
                signe
              />
              {l.part == null && (
                <p className="note">
                  La part déductible des dépenses du {l.nom.toLowerCase()} dépend de son usage locatif : <Link href="/reglages/comptes">réglez-le dans Réglages › Comptes</Link> une fois confirmé avec votre fiscaliste.
                </p>
              )}
              {l.aTrancher.length > 0 && (
                <p className="note b-muted">
                  Hors des dépenses de l’année : {l.aTrancher.map((x) => `${x.description} (${montant(x.cents)}, ${x.nature === 'amelioration' ? 'amélioration' : 'à trancher'})`).join(' ; ')}. <Link href="/transactions/factures#travaux">Registre des travaux</Link>
                </p>
              )}
              <p className="note b-muted">{l.pieces.length ? `${l.pieces.length} pièce${l.pieces.length > 1 ? 's' : ''} justificative${l.pieces.length > 1 ? 's' : ''} dans l’export.` : 'Aucune pièce encore : déposez factures, polices et comptes de taxes du bien.'}</p>
            </Panneau>
          ))}

          {d.revenus.length > 0 && (
            <Panneau titre="Autres revenus" sous="Les feuillets officiels font foi ; ces montants servent à vérifier qu’aucun ne manque.">
              <table className="t">
                <tbody>
                  {d.revenus.map((r) => (
                    <tr key={r.cle}>
                      <td>{r.nom}<span className="note b-muted">{r.note}</span></td>
                      <td className="note">{r.formulaire}</td>
                      <td className="n">{montant(r.cents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panneau>
          )}

          <Panneau titre="Étiquettes fiscales" sous="Posées dans Transactions (une opération, ou toutes celles d’un marchand) ou sur un article Amazon. Les outils IA et logiciels restent personnels : jamais proposés comme déductibles.">
            <table className="t">
              <tbody>
                {d.etiquettes.map((e) => (
                  <tr key={e.id}>
                    <td>{e.nom}<span className="note b-muted">{e.note}</span></td>
                    <td className="note">{e.formulaire}</td>
                    <td className="n">{e.n ? montant(e.cents) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panneau>
        </>
      )}

      <Panneau titre="REER et REEE" sous={`Cotisations repérées dans vos relevés (catégorie Épargne). Celles des 60 premiers jours de ${annee + 1} comptent aussi pour ${annee}.`}>
        <Rangees
          lignes={[
            { cle: 'reer', gauche: `Cotisations REER ${annee}`, droite: montant(d.reer.cotisations) },
            { cle: 'droits', gauche: `Droits REER pour ${annee + 1} (avis de cotisation)`, droite: d.reer.droits != null ? montant(d.reer.droits) : 'à saisir' },
            { cle: 'reee', gauche: `Cotisations REEE ${annee}`, droite: montant(d.reee.cotisations) },
          ]}
        />
        <form action={droitsReerAction} className="doc-form">
          <input type="hidden" name="annee" value={annee + 1} />
          <label className="note">
            Droits REER pour {annee + 1} ($, sur votre avis de cotisation)
            <input className="inp" name="montant" inputMode="decimal" defaultValue={d.reer.droits != null ? String(d.reer.droits / 100) : ''} style={{ width: 140 }} />
          </label>
          <button className="b-btn" type="submit">Enregistrer</button>
        </form>
      </Panneau>

      <div className="doc-g2">
        <Panneau titre="L’export contient">
          <Rangees
            lignes={[
              { cle: 'x', gauche: 'Classeur Excel', droite: 'une feuille par élément' },
              { cle: 'p', gauche: 'Pièces justificatives', droite: 'factures, polices, taxes, reçus' },
              { cle: 'o', gauche: 'Opérations retenues', droite: 'avec lien vers le relevé' },
            ]}
          />
        </Panneau>
        <Panneau titre="À savoir">
          <p className="note" style={{ margin: 0 }}>
            Frais des biens déclarés à la main ({montant(d.fraisDeclaresIgnores)} par an) : pas comptés ici, faute de pièce. Déposez les factures, polices et comptes de taxes, ou rattachez leurs paiements au bien dans Transactions. Les rentes après impôt et la récupération de la PSV sont dans Retraite.
          </p>
        </Panneau>
      </div>
    </>
  )
}
