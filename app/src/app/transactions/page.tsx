import Link from 'next/link'
import { asc, eq } from 'drizzle-orm'
import { Tete, Vide } from '@/components/ui'
import { BarresParMois } from '@/components/graphes'
import { bd } from '@/lib/db'
import * as s from '@/lib/db/schema'
import { dateCourte, montant } from '@/lib/format'
import { chercher, marchandParMois, moisConnus, NATURES_LIBELLE, nbSemblables, source, uneOperation, type Filtres } from '@/lib/transactions'
import { Message } from '../reglages/Message'
import { corrigerAction, separerAction, transfertAction } from './actions'
import { deciderAction } from './abonnements/actions'
import { PiecesOperation } from '@/components/pieces-operation'

export const dynamic = 'force-dynamic'

type Params = Filtres & { op?: string; ok?: string; erreur?: string }
const CLES = ['q', 'mois', 'du', 'au', 'compte', 'nature', 'categorie', 'bien', 'marchand'] as const
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
const moisLong = (m: string) => `${MOIS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`
const PAR: Record<string, string> = { vous: 'votre correction', marchand: 'règle du marchand', classeur: 'le classeur', estimation: 'estimé par l’échéancier', ventilation: 'lu sur le relevé du prêt', separe: 'part d’un achat séparé' }

function lien(f: Filtres, change: Partial<Params>): string {
  const p = new URLSearchParams()
  for (const k of CLES) if (f[k]) p.set(k, f[k]!)
  for (const [k, v] of Object.entries(change)) {
    if (v) p.set(k, v)
    else p.delete(k)
  }
  const q = p.toString()
  return `/transactions${q ? `?${q}` : ''}`
}

export default async function Transactions({ searchParams }: { searchParams: Promise<Params> }) {
  const sp = await searchParams
  const f: Filtres = Object.fromEntries(CLES.map((k) => [k, typeof sp[k] === 'string' && sp[k] ? sp[k] : undefined]))
  const b = bd()
  const tous = Object.values(f).every((v) => !v)
  const { rows, n, totaux } = chercher(b, f)
  const mois = moisConnus(b)
  if (!mois.length)
    return (
      <>
        <div className="topline"><span className="note">Transactions</span></div>
        <Vide icone="transactions" titre="Aucune opération" texte="Les opérations apparaîtront ici après vos premiers dépôts. En mode démo, une famille fictive remplit cet écran." />
      </>
    )
  const comptes = b.select().from(s.compte).orderBy(asc(s.compte.institution), asc(s.compte.nom)).all()
  const categories = b.select().from(s.categorie).where(eq(s.categorie.actif, true)).orderBy(asc(s.categorie.ordre)).all()
  const biens = b.select().from(s.bien).all()
  const choisie = sp.op ? uneOperation(b, sp.op) : undefined
  const parMarchand = f.marchand ? marchandParMois(b, f.marchand) : null
  const retour = new URLSearchParams(Object.entries({ ...f, op: sp.op }).filter(([, v]) => v) as [string, string][]).toString()

  const parMois = new Map<string, typeof rows>()
  for (const r of rows) {
    const m = r.o.dateOperation.slice(0, 7)
    parMois.set(m, [...(parMois.get(m) ?? []), r])
  }
  const exporter = `/transactions/export?${new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][])}`

  return (
    <>
      <div className="topline">
        <span className="note">Transactions</span>
        <a className="b-btn b-btn--quiet" href={exporter} download>Exporter pour Excel</a>
      </div>
      <nav className="b-voisins" aria-label="Écrans voisins">
        <Link href="/transactions/abonnements">Abonnements</Link>
        <Link href="/transactions/factures">Factures et contrats</Link>
        <Link href="/transactions/amazon">Amazon</Link>
      </nav>
      <Tete
        titre={tous ? `${n} opérations, les plus récentes d’abord` : `${n} opération${n > 1 ? 's' : ''} trouvée${n > 1 ? 's' : ''}`}
        contexte={
          <>
            {f.du || f.au ? <>{f.du ? `De ${moisLong(f.du)}` : 'Jusqu’'}{f.au ? `${f.du ? ' à' : 'à'} ${moisLong(f.au)}` : ''} · <Link href={lien(f, { du: undefined, au: undefined, op: undefined })}>toutes les dates</Link>. </> : null}
            Revenus {montant(totaux.revenus)}, dépenses {montant(totaux.depenses)} (intérêts compris, remboursements déduits).
            {totaux.autres.n > 0 && <> À part, ni revenus ni dépenses (virements entre vos comptes, paiements de carte, capital, épargne, à classer) : {montant(totaux.autres.entrees)} entrés, {montant(totaux.autres.sorties)} sortis.</>}
            {' '}Touchez une ligne pour la corriger ; chaque correction est inscrite au journal et s’annule dans Réglages › Système.
          </>
        }
      />
      <Message ok={sp.ok} erreur={sp.erreur} />

      <form className="tx-filtres b-card" method="get" action="/transactions">
        <input className="inp tx-q" type="search" name="q" defaultValue={f.q ?? ''} placeholder="Chercher un marchand, un montant…" aria-label="Recherche" />
        <select className="inp" name="mois" defaultValue={f.mois ?? ''} aria-label="Période">
          <option value="">Toutes les dates</option>
          {[...new Set(mois.map((m) => m.slice(0, 4)))].map((a) => <option key={a} value={a}>Année {a}</option>)}
          {mois.map((m) => <option key={m} value={m}>{moisLong(m)}</option>)}
        </select>
        <select className="inp" name="compte" defaultValue={f.compte ?? ''} aria-label="Compte">
          <option value="">Tous les comptes</option>
          {comptes.map((c) => <option key={c.id} value={c.id}>{c.nom}{c.derniers4 ? ` ··${c.derniers4}` : ''}</option>)}
        </select>
        <select className="inp" name="nature" defaultValue={f.nature ?? ''} aria-label="Nature">
          <option value="">Toutes natures</option>
          <option value="depenses">Dépenses, intérêts et remboursements</option>
          {Object.entries(NATURES_LIBELLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          <option value="aucune">Nature inconnue</option>
        </select>
        <select className="inp" name="categorie" defaultValue={f.categorie ?? ''} aria-label="Catégorie">
          <option value="">Toutes catégories</option>
          <option value="aucune">Sans catégorie</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
        </select>
        <select className="inp" name="bien" defaultValue={f.bien ?? ''} aria-label="Bien">
          <option value="">Tous les biens</option>
          {biens.map((x) => <option key={x.id} value={x.id}>{x.nom}</option>)}
        </select>
        {f.marchand && <input type="hidden" name="marchand" value={f.marchand} />}
        {f.du && <input type="hidden" name="du" value={f.du} />}
        {f.au && <input type="hidden" name="au" value={f.au} />}
        <div className="tx-boutons">
          <button className="b-btn b-btn--pri" type="submit">Filtrer</button>
          {!tous && <Link className="b-btn b-btn--quiet" href="/transactions">Tout effacer</Link>}
        </div>
      </form>

      {parMarchand && (
        <section className="b-card" style={{ padding: 16, marginBottom: 16 }}>
          <h2 className="titre-section" style={{ marginTop: 0 }}>{parMarchand.marchand.nom}, mois par mois : {montant(parMarchand.total)} sur 12 mois</h2>
          <p className="b-sub note">Dépense nette (achats moins crédits) des 12 mois qui finissent au dernier mois où il apparaît. <Link href={lien(f, { marchand: undefined, op: undefined })}>Retirer ce marchand du filtre</Link></p>
          <BarresParMois donnees={parMarchand.mois} libelle={`${parMarchand.marchand.nom}, mois par mois`} />
        </section>
      )}

      {choisie && <Correction r={choisie} categories={categories} biens={biens} retour={retour} fermer={lien(f, { op: undefined })} semblables={nbSemblables(b, choisie.o)} />}

      {!rows.length && <p className="corps b-muted">Aucune opération ne correspond à ces filtres.</p>}
      {[...parMois.entries()].map(([m, lignes]) => (
        <section key={m}>
          <h2 className="titre-section mois-h">{moisLong(m)}</h2>
          <ul className="ops b-card">
            {lignes.map((r) => (
              <li key={r.o.id} className={sp.op === r.o.id ? 'is-choisie' : undefined}>
                <span className="d note b-muted">{dateCourte(r.o.dateOperation).replace(/ \d{4}$/, '')}</span>
                <span className="x">
                  <Link className="corps tx-lien" href={`${lien(f, { op: r.o.id })}#op`} scroll={false}>{r.o.descriptionMasquee}</Link>
                  <span className="note b-muted">
                    {r.categorie ?? (r.o.nature === 'transfert' ? 'Transfert' : 'À classer')}
                    {r.bien ? ` · ${r.bien}` : ''} · {r.compte}{r.derniers4 ? ` ··${r.derniers4}` : ''} · {source(r.genre, r.o.regleId)}
                    {r.o.statut === 'en_attente_decision' ? ' · à vérifier' : ''}
                    {r.marchand && r.o.marchandId !== f.marchand && (
                      <> · <Link href={lien(f, { marchand: r.o.marchandId!, op: undefined })}>{r.marchand} par mois</Link></>
                    )}
                  </span>
                </span>
                <span className="m b-num">{montant(r.o.montantCents, { decimales: true, signe: true })}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {n > rows.length && <p className="note b-muted">Les {rows.length} plus récentes sur {n}. Filtrez pour voir les autres, ou exportez tout.</p>}
    </>
  )
}

function Correction({
  r,
  categories,
  biens,
  retour,
  fermer,
  semblables,
}: {
  r: NonNullable<ReturnType<typeof uneOperation>>
  categories: (typeof s.categorie.$inferSelect)[]
  biens: (typeof s.bien.$inferSelect)[]
  retour: string
  fermer: string
  semblables: number
}) {
  const o = r.o
  const peutRegle = !!r.marchand
  const groupes = [...new Set(categories.map((c) => c.groupe))]
  const ChoixCategorie = ({ name, defaut }: { name: string; defaut?: string }) => (
    <select className="inp" name={name} defaultValue={defaut ?? ''} aria-label="Catégorie">
      <option value="">Sans catégorie</option>
      {groupes.map((g) => (
        <optgroup key={g} label={g}>
          {categories.filter((c) => c.groupe === g).map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
        </optgroup>
      ))}
    </select>
  )
  return (
    <section className="b-card tx-correction" id="op">
      <div className="tx-correction-tete">
        <h2 className="titre-section" style={{ margin: 0 }}>Correction : {o.descriptionMasquee}, {montant(o.montantCents, { decimales: true, signe: true })}</h2>
        <Link className="b-btn b-btn--quiet" href={fermer} scroll={false}>Fermer</Link>
      </div>
      <p className="note b-muted">
        {dateCourte(o.dateOperation)} · {r.compte}{r.derniers4 ? ` ··${r.derniers4}` : ''} · {o.nature ? NATURES_LIBELLE[o.nature] : 'nature inconnue'}
        {r.categorie ? ` · ${r.categorie}${o.regleId && PAR[o.regleId] ? ` (${PAR[o.regleId]})` : ''}` : ' · sans catégorie'}
        {r.marchand ? ` · marchand ${r.marchand.nom}` : ''}
      </p>
      <form action={corrigerAction} className="form">
        <input type="hidden" name="id" value={o.id} />
        <input type="hidden" name="retour" value={retour} />
        <div className="duo">
          <label className="champ"><span className="note">Catégorie</span><ChoixCategorie name="categorie" defaut={o.categorieId ?? undefined} /></label>
          <label className="champ">
            <span className="note">Bien</span>
            <select className="inp" name="bien" defaultValue={o.bienId ?? ''} aria-label="Bien">
              <option value="">Aucun (famille)</option>
              {biens.map((x) => <option key={x.id} value={x.id}>{x.nom}</option>)}
            </select>
          </label>
        </div>
        <fieldset className="tx-portee">
          <legend className="note">Pour quelles opérations ?</legend>
          <label><input type="radio" name="portee" value="une" defaultChecked={!peutRegle} /> Celle-ci seulement</label>
          {semblables > 0 && <label><input type="radio" name="portee" value="semblables" /> Aussi les {semblables} opération{semblables > 1 ? 's' : ''} semblable{semblables > 1 ? 's' : ''} passée{semblables > 1 ? 's' : ''} du même marchand</label>}
          {peutRegle && <label><input type="radio" name="portee" value="regle" defaultChecked /> Et les futures : la catégorie devient celle de {r.marchand!.nom} (une dépense seulement)</label>}
        </fieldset>
        <div className="tx-boutons">
          <button className="b-btn b-btn--pri" type="submit">Enregistrer</button>
          {r.document && <a className="b-btn b-btn--quiet" href={`/deposer/${r.document.id}/original`} target="_blank" rel="noreferrer">Voir l’original</a>}
        </div>
      </form>
      {o.nature !== 'transfert' && o.statut === 'actif' && (
        <form action={transfertAction} style={{ marginTop: 8 }}>
          <input type="hidden" name="id" value={o.id} />
          <input type="hidden" name="retour" value={retour} />
          <button className="b-btn b-btn--quiet" type="submit">C’est un transfert entre nos comptes</button>
        </form>
      )}
      {r.marchand && o.montantCents < 0 && (
        <form action={deciderAction} style={{ marginTop: 8 }}>
          <input type="hidden" name="marchand" value={r.marchand.id} />
          <input type="hidden" name="statut" value="actif" />
          <input type="hidden" name="aLaMain" value="1" />
          <input type="hidden" name="depuis" value="/transactions" />
          <button className="b-btn b-btn--quiet" type="submit">C’est un abonnement</button>
        </form>
      )}
      {o.statut === 'actif' && (
        <details className="tx-separer">
          <summary className="note">Séparer cet achat en plusieurs catégories</summary>
          <form action={separerAction} className="form">
            <input type="hidden" name="id" value={o.id} />
            <input type="hidden" name="retour" value={retour} />
            <p className="note b-muted" style={{ margin: 0 }}>Les parts doivent faire exactement {montant(Math.abs(o.montantCents), { decimales: true })}.</p>
            {[1, 2, 3].map((i) => (
              <div className="duo" key={i}>
                <input className="inp" name={`montant${i}`} inputMode="decimal" placeholder={i < 3 ? `Montant de la part ${i}` : 'Part 3 (facultative)'} aria-label={`Montant de la part ${i}`} />
                <ChoixCategorie name={`cat${i}`} defaut={i === 1 ? (o.categorieId ?? undefined) : undefined} />
              </div>
            ))}
            <div className="tx-boutons"><button className="b-btn" type="submit">Séparer</button></div>
          </form>
        </details>
      )}
      <PiecesOperation op={o} retour={retour} />
    </section>
  )
}
