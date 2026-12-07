// Placements : positions, cours de clôture du soir, concentration et rendement de 12 mois.
import Link from 'next/link'
import { Retour, Tete, Vide } from '@/components/ui'
import { Kpi, Kpis } from '@/components/analyse'
import { Panneau, pct } from '@/components/documents'
import { bd } from '@/lib/db'
import { etatCours, lireCleCours } from '@/lib/documents/cours'
import { lecturesEnAttente } from '@/lib/documents/factures'
import { ecranPlacements } from '@/lib/documents/placements'
import { dateCourte, dateHeure, montant } from '@/lib/format'
import { Message } from '../../reglages/Message'
import { lireGardesAction } from '../../transactions/factures/actions'
import { cleCoursAction, coursAction } from './actions'
import { reponsePlacements } from '@/lib/reponses'

export const dynamic = 'force-dynamic'

const varPct = (x: number | null) => (x == null ? '—' : `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x * 100).toFixed(1).replace('.', ',')} %`)

export default async function Placements({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const sp = await searchParams
  const t = bd()
  const e = ecranPlacements(t)
  const cle = lireCleCours()
  const etat = etatCours(t)
  const attente = lecturesEnAttente(t)
  if (!e.comptes.length)
    return (
      <>
        <Retour href="/patrimoine" libelle="Patrimoine" />
        <Vide titre="Aucun compte de placement" texte="Déposez vos relevés de placement (REER, CRI, REEE, courtage) : Boussole en tire la valeur, puis les positions." action={<Link className="b-btn b-btn--pri" href="/deposer">Déposer un relevé</Link>} />
      </>
    )
  return (
    <>
      <Retour href="/patrimoine" libelle="Patrimoine" />
      <Tete
        sur="Nos placements sont-ils trop concentrés ?"
        titre={reponsePlacements(t)?.titre ?? 'Nos placements sont-ils trop concentrés ?'}
        chiffre={<span className="chiffre b-num">{montant(e.total)}</span>}
        contexte={etat ? `Cours de clôture mis à jour le ${dateHeure(etat.quand)} · USD/CAD de la Banque du Canada.` : 'Valeurs des derniers relevés ; les cours de clôture arrivent chaque soir à 18 h une fois la clé Twelve Data saisie.'}
      />
      <Message ok={sp.ok} erreur={sp.erreur} />
      <Kpis>
        <Kpi titre="Total" valeur={montant(e.total)} note={`${e.comptes.length} compte${e.comptes.length > 1 ? 's' : ''} de placement`} />
        <Kpi titre="Hier" valeur={e.hier != null ? montant(e.hier, { signe: true }) : '—'} note="titres cotés seulement" ton={e.hier == null ? undefined : e.hier < 0 ? 'mauvais' : 'bon'} />
        <Kpi titre="Concentration" valeur={e.concentration != null ? pct(e.concentration) : '—'} note="dans les 5 premiers titres" ton={e.concentration != null && e.concentration > 0.6 ? 'mauvais' : undefined} />
        <Kpi titre="REEE" valeur={montant(e.reee)} note="réservé aux études" />
      </Kpis>

      {attente.positions > 0 && (
        <div className="b-card doc-alerte">
          <p className="corps" style={{ marginTop: 0 }}>
            {attente.positions} relevé{attente.positions > 1 ? 's' : ''} de placement dont les positions (titres et quantités) n’ont pas encore été lues. {attente.message}
          </p>
          <form action={lireGardesAction}>
            <input type="hidden" name="quoi" value="positions" />
            <button className="b-btn" type="submit">Lire les positions avec Claude (quelques cents par relevé)</button>
          </form>
        </div>
      )}

      {e.titres.length > 0 && (
        <Panneau titre="Par titre" sous="Positions du dernier relevé de chaque compte. Titres américains au cours de clôture (Twelve Data) ; titres de Toronto et fonds à la valeur du dernier relevé, faute de source gratuite confirmée.">
          <div className="doc-tableau">
            <table className="t">
              <thead>
                <tr><th>Titre</th><th className="doc-masque-n">Détenu dans</th><th className="n">Valeur</th><th className="n">Hier</th><th className="n">Part</th></tr>
              </thead>
              <tbody>
                {e.titres.map((x) => (
                  <tr key={x.titreId}>
                    <td>{x.titre}{x.symbole ? ` (${x.symbole})` : ''}{!x.cote && <span className="note b-muted">valeur du relevé</span>}</td>
                    <td className="doc-masque-n note">{x.comptes.join(', ')}</td>
                    <td className="n">{montant(x.valeurCents)}</td>
                    <td className={`n ${x.variationJour != null ? (x.variationJour < 0 ? 'neg' : 'pos') : ''}`}>{varPct(x.variationJour)}</td>
                    <td className="n">{pct(x.part)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {e.concentration != null && <p className="note b-muted">{pct(e.concentration)} de vos placements sont dans 5 titres. C’est un constat, pas un conseil de placement.</p>}
        </Panneau>
      )}

      <Panneau titre="Par compte" sous="Valeur au dernier relevé, revalorisée chaque soir pour les titres cotés.">
        <table className="t">
          <tbody>
            {e.comptes.map((c) => (
              <tr key={c.compteId}>
                <td><Link href={`/transactions?compte=${c.compteId}`}>{c.nom}{c.derniers4 ? ` ··${c.derniers4}` : ''}</Link><span className="note b-muted">{c.institution} · au {dateCourte(c.date)}</span></td>
                <td className="n">{montant(c.cents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {e.unSeulTitre.map((x) => (
          <p key={x.compteId} className="note b-muted">
            {x.compte} tient dans un seul titre : {x.titre}{x.symbole ? ` (${x.symbole})` : ''}, {montant(x.valeurCents)}, soit {pct(x.partTotal)} de vos placements. Si c’est l’action de votre employeur, votre salaire, votre rente et cette épargne dépendent de la même entreprise. C’est un constat, pas un conseil de placement.
          </p>
        ))}
      </Panneau>

      {e.rendement && (
        <div className="b-card doc-alerte">
          <b>Rendement de 12 mois</b>{' '}
          <span className="corps">
            {montant(e.rendement.cents, { signe: true })} : la variation de valeur des placements moins l’épargne versée ({montant(e.rendement.apports)}). Il entre dans la <Link href="/analyses/reconciliation">vérification de la valeur nette</Link>.
          </span>
        </div>
      )}

      <Panneau titre="Cours du soir" sous="Twelve Data : clé gratuite (800 demandes par jour, 8 par minute), créée sur twelvedata.com. Elle est gardée sur le Beelink, jamais affichée en entier.">
        <form action={cleCoursAction} className="doc-form">
          <label className="note">
            Clé Twelve Data {cle ? `(enregistrée, …${cle.slice(-4)})` : ''}
            <input className="inp" name="cle" type="password" autoComplete="off" placeholder={cle ? 'Remplacer la clé' : 'Coller la clé'} />
          </label>
          <button className="b-btn" type="submit">Enregistrer</button>
          {cle && <button className="b-btn b-btn--quiet" type="submit" name="effacer" value="1" formNoValidate>Effacer</button>}
        </form>
        <form action={coursAction} className="doc-form">
          <button className="b-btn b-btn--quiet" type="submit">Mettre à jour les cours maintenant</button>
          {etat && <span className="note b-muted">Dernière fois : {etat.message}.</span>}
        </form>
      </Panneau>
    </>
  )
}
