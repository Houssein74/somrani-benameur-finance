import Link from 'next/link'
import { Retour, Tete } from '@/components/ui'
import { bd } from '@/lib/db'
import { abonnements, resume, STATUT_LIBELLE, type Abonnement } from '@/lib/abonnements'
import { dateCourte, montant } from '@/lib/format'
import { Message } from '../../reglages/Message'
import { deciderAction } from './actions'

export const dynamic = 'force-dynamic'

const CHIP: Record<string, string> = { actif: '', a_annuler: 'b-chip--bad', a_bloquer: 'b-chip--bad', annule: 'b-chip--good' }

function Ligne({ a }: { a: Abonnement }) {
  return (
    <div className="ab-row" id={`a-${a.marchandId}`}>
      <span className="x">
        <span className="corps">{a.nom}</span>
        <span className="note b-muted">
          {a.categorie ?? 'Sans catégorie'} · {a.frequence === 'mensuel' ? 'chaque mois' : 'chaque année'}
          {a.dernier ? ` · dernier le ${dateCourte(a.dernier)}` : ' · aucun prélèvement trouvé'}
          {a.dernier && !a.arrete && a.statut !== 'annule' ? ` · prochain vers le ${dateCourte(a.prochain)}` : ''}
        </span>
        <span className="ab-chips">
          <span className={`b-chip ${CHIP[a.statut]}`}>{STATUT_LIBELLE[a.statut]}</span>
          {a.revient && <span className="b-chip b-chip--bad">prélevé de nouveau le {dateCourte(a.revient.date)} ({montant(a.revient.cents, { decimales: true })})</span>}
          {a.hausse && <span className="b-chip b-chip--watch">hausse : {montant(a.hausse.de, { decimales: true })} → {montant(a.hausse.a, { decimales: true })}</span>}
          {a.dernier && <span className="b-chip">{a.payeCes3Mois ? 'payé ces 3 mois' : 'pas payé ces 3 mois'}</span>}
          {a.arrete && a.dernier && a.statut === 'actif' && <span className="b-chip">plus prélevé, sans doute arrêté</span>}
        </span>
        {a.note && <span className="note">{a.note}</span>}
      </span>
      <span className="b-num ab-m">{a.montantCents ? `${montant(a.montantCents, { decimales: true })}${a.frequence === 'annuel' ? ' /an' : ' /mois'}` : '—'}</span>
      <form action={deciderAction} className="ab-form">
        <input type="hidden" name="marchand" value={a.marchandId} />
        <select className="inp" name="statut" defaultValue={a.statut} aria-label={`Statut de ${a.nom}`}>
          {Object.entries(STATUT_LIBELLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <input className="inp" name="note" defaultValue={a.note ?? ''} placeholder="Note (facultative)" aria-label={`Note sur ${a.nom}`} />
        <button className="b-btn b-btn--quiet" type="submit">Enregistrer</button>
      </form>
    </div>
  )
}

type Sp = { ok?: string; erreur?: string; statut?: string; cat?: string }

/** Les filtres : par statut, puis par catégorie. Des liens (l'écran reste un écran serveur), qui gardent l'autre filtre. */
function Filtres({ liste, sp }: { liste: Abonnement[]; sp: Sp }) {
  const lien = (x: { statut?: string; cat?: string }) => {
    const q = new URLSearchParams()
    const statut = 'statut' in x ? x.statut : sp.statut
    const cat = 'cat' in x ? x.cat : sp.cat
    if (statut) q.set('statut', statut)
    if (cat) q.set('cat', cat)
    const t = q.toString()
    return `/transactions/abonnements${t ? `?${t}` : ''}`
  }
  const dansCat = liste.filter((a) => !sp.cat || (a.categorie ?? 'Sans catégorie') === sp.cat)
  const dansStatut = liste.filter((a) => !sp.statut || a.statut === sp.statut)
  const cats = [...new Set(liste.map((a) => a.categorie ?? 'Sans catégorie'))].sort((a, b) => a.localeCompare(b, 'fr'))
  return (
    <>
      <nav className="b-filtres" aria-label="Filtrer par statut">
        <Link href={lien({ statut: undefined })} aria-current={!sp.statut ? 'page' : undefined}>Tous ({dansCat.length})</Link>
        {Object.entries(STATUT_LIBELLE).map(([k, v]) => {
          const n = dansCat.filter((a) => a.statut === k).length
          return n || sp.statut === k ? <Link key={k} href={lien({ statut: k })} aria-current={sp.statut === k ? 'page' : undefined}>{v} ({n})</Link> : null
        })}
      </nav>
      {cats.length > 1 && (
        <nav className="b-filtres" aria-label="Filtrer par catégorie">
          <Link href={lien({ cat: undefined })} aria-current={!sp.cat ? 'page' : undefined}>Toutes les catégories</Link>
          {cats.map((c) => {
            const n = dansStatut.filter((a) => (a.categorie ?? 'Sans catégorie') === c).length
            return n || sp.cat === c ? <Link key={c} href={lien({ cat: c })} aria-current={sp.cat === c ? 'page' : undefined}>{c} ({n})</Link> : null
          })}
        </nav>
      )}
    </>
  )
}

export default async function Abonnements({ searchParams }: { searchParams: Promise<Sp> }) {
  const sp = await searchParams
  const liste = abonnements(bd())
  const r = resume(liste)
  const filtres = liste.filter((a) => (!sp.statut || a.statut === sp.statut) && (!sp.cat || (a.categorie ?? 'Sans catégorie') === sp.cat))
  const vivants = filtres.filter((a) => !a.arrete || a.statut !== 'actif')
  const arretes = filtres.filter((a) => a.arrete && a.statut === 'actif')
  return (
    <>
      <Retour href="/transactions" libelle="Transactions" />
      <Tete
        titre={liste.length ? `${montant(r.coutMois)} par mois d’abonnements, ${montant(r.coutMois * 12)} par an` : 'Aucun abonnement repéré'}
        contexte="Repérés seuls dans vos relevés : même marchand, montant stable, chaque mois ou chaque année. Un service marqué « à annuler » ou « à bloquer » est surveillé : un nouveau prélèvement est signalé ici."
      />
      <Message ok={sp.ok} erreur={sp.erreur} />
      <div className="kpis">
        <div className="b-card kpi"><span className="note b-muted">Coût actuel</span><b className="b-num">{montant(r.coutMois)}/mois</b><span className="note b-muted">{montant(r.coutMois * 12)} par an</span></div>
        <div className="b-card kpi"><span className="note b-muted">Déjà annulés</span><b className="b-num">{montant(r.annulesAn)}</b><span className="note b-muted">économisés par an</span></div>
        <div className="b-card kpi"><span className="note b-muted">À faire</span><b className="b-num">{montant(r.aFaireAn)}</b><span className="note b-muted">par an si bloqués ou annulés</span></div>
      </div>
      {r.revenus > 0 && <p className="err-msg" role="alert">{r.revenus} service{r.revenus > 1 ? 's' : ''} marqué{r.revenus > 1 ? 's' : ''} pour être arrêté{r.revenus > 1 ? 's' : ''} a été prélevé de nouveau.</p>}
      {liste.length > 0 && <Filtres liste={liste} sp={sp} />}
      {liste.length > 0 && !filtres.length && <p className="note b-muted">Aucun abonnement avec ces filtres.</p>}
      {vivants.length > 0 && (
        <section className="b-card" style={{ padding: '4px 16px', marginBottom: 16 }}>
          <h2 className="titre-section">Les plus chers d’abord</h2>
          {vivants.map((a) => <Ligne key={a.marchandId} a={a} />)}
        </section>
      )}
      {arretes.length > 0 && (
        <details className="b-card" style={{ padding: '4px 16px', marginBottom: 16 }}>
          <summary className="titre-section" style={{ padding: '12px 0', cursor: 'pointer' }}>Plus prélevés depuis deux échéances ({arretes.length})</summary>
          {arretes.map((a) => <Ligne key={a.marchandId} a={a} />)}
        </details>
      )}
      <p className="note b-muted">
        Un service manque ? Ouvrez une de ses opérations dans Transactions et touchez « C’est un abonnement ».{' '}
        {liste.length > 0 && <a href="/transactions/abonnements/export" download>Exporter pour Excel</a>}
      </p>
    </>
  )
}
