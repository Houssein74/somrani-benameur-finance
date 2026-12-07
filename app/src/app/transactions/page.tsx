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

type Params = Filtres & { op?: string; ok?: string; erreur?: string; n?: string }
const CLES = ['q', 'mois', 'du', 'au', 'compte', 'nature', 'categorie', 'bien', 'marchand'] as const
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
const moisLong = (m: string) => `${MOIS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`
const PAR: Record<string, string> = { vous: 'votre correction', marchand: 'règle du marchand', classeur: 'le classeur', estimation: 'estimé par l’échéancier', ventilation: 'lu sur le relevé du prêt', separe: 'part d’un achat séparé' }

/** Audit UI (lot 2) : 50 opérations, puis « Voir 50 de plus ». */
const PAR_PAGE = 50
/** Les filtres des listes déroulantes (la recherche reste toujours visible). */
const LISTES = ['mois', 'compte', 'nature', 'categorie', 'bien'] as const
/** Ce que dit la source d'une ligne, seulement quand c'est utile (« fait par l'app » ou « relevé » sont la règle, pas l'exception). */
const SOURCES_UTILES = new Set(['estimé', 'séparé', 'capture', 'export'])

function lien(f: Filtres & { n?: string }, change: Partial<Params>): string {
  const p = new URLSearchParams()
  for (const k of CLES) if (f[k]) p.set(k, f[k]!)
  if (f.n) p.set('n', f.n)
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
  const montrer = Math.min(Math.max(Number(sp.n) || PAR_PAGE, PAR_PAGE), 5000)
  const { rows, n, totaux } = chercher(b, f, montrer)
  // La profondeur affichée suit la ligne ouverte et la correction : on revient au même endroit de la liste.
  const fp = { ...f, n: montrer > PAR_PAGE ? String(montrer) : undefined }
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
  const retour = new URLSearchParams(Object.entries({ ...fp, op: sp.op }).filter(([, v]) => v) as [string, string][]).toString()

  const parMois = new Map<string, typeof rows>()
  for (const r of rows) {
    const m = r.o.dateOperation.slice(0, 7)
    parMois.set(m, [...(parMois.get(m) ?? []), r])
  }
  const nomDe = (k: (typeof LISTES)[number], v: string): string => {
    if (k === 'mois') return v.length === 4 ? `Année ${v}` : moisLong(v)
    if (k === 'compte') return comptes.find((c) => c.id === v)?.nom ?? v
    if (k === 'nature') return v === 'depenses' ? 'Dépenses' : v === 'aucune' ? 'Nature inconnue' : (NATURES_LIBELLE as Record<string, string>)[v] ?? v
    if (k === 'categorie') return v === 'aucune' ? 'Sans catégorie' : (categories.find((c) => c.id === v)?.nom ?? v)
    return biens.find((x) => x.id === v)?.nom ?? v
  }
  const actifs: [string, string][] = [
    ...(f.q ? [['q', `« ${f.q} »`] as [string, string]] : []),
    ...LISTES.filter((k) => f[k]).map((k): [string, string] => [k, nomDe(k, f[k]!)]),
  ]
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
            {' '}Touchez une ligne pour la corriger.
          </>
        }
      />
      <Message ok={sp.ok} erreur={sp.erreur} />

      <form className="tx-filtres b-card" method="get" action="/transactions">
        <div className="tx-cherche">
          <input className="inp tx-q" type="search" name="q" defaultValue={f.q ?? ''} placeholder="Marchand ou montant…" aria-label="Recherche" />
          <button className="b-btn b-btn--pri" type="submit">Chercher</button>
        </div>
        <details className="tx-plus">
          <summary className="b-btn b-btn--sec">Filtres{actifs.length ? ` (${actifs.length})` : ''}</summary>
          <div className="tx-listes">
            <label className="champ"><span className="note">Période</span>
              <select className="inp" name="mois" defaultValue={f.mois ?? ''}>
                <option value="">Toutes les dates</option>
                {[...new Set(mois.map((m) => m.slice(0, 4)))].map((a) => <option key={a} value={a}>Année {a}</option>)}
                {mois.map((m) => <option key={m} value={m}>{moisLong(m)}</option>)}
              </select>
            </label>
            <label className="champ"><span className="note">Compte</span>
              <select className="inp" name="compte" defaultValue={f.compte ?? ''}>
                <option value="">Tous les comptes</option>
                {comptes.map((c) => <option key={c.id} value={c.id}>{c.nom}{c.derniers4 ? ` ··${c.derniers4}` : ''}</option>)}
              </select>
            </label>
            <label className="champ"><span className="note">Nature</span>
              <select className="inp" name="nature" defaultValue={f.nature ?? ''}>
                <option value="">Toutes natures</option>
                <option value="depenses">Dépenses, intérêts et remboursements</option>
                {Object.entries(NATURES_LIBELLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                <option value="aucune">Nature inconnue</option>
              </select>
            </label>
            <label className="champ"><span className="note">Catégorie</span>
              <select className="inp" name="categorie" defaultValue={f.categorie ?? ''}>
                <option value="">Toutes catégories</option>
                <option value="aucune">Sans catégorie</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
              </select>
            </label>
            <label className="champ"><span className="note">Bien</span>
              <select className="inp" name="bien" defaultValue={f.bien ?? ''}>
                <option value="">Tous les biens</option>
                {biens.map((x) => <option key={x.id} value={x.id}>{x.nom}</option>)}
              </select>
            </label>
            <div className="tx-boutons">
              <button className="b-btn b-btn--pri" type="submit">Appliquer</button>
            </div>
          </div>
        </details>
        {f.marchand && <input type="hidden" name="marchand" value={f.marchand} />}
        {f.du && <input type="hidden" name="du" value={f.du} />}
        {f.au && <input type="hidden" name="au" value={f.au} />}
        {!tous && (
          <div className="tx-actifs" aria-label="Filtres actifs">
            {actifs.map(([k, mot]) => (
              <Link key={k} className="tx-pastille" href={lien(f, { [k]: undefined, op: undefined })} aria-label={`Retirer le filtre ${mot}`}>
                {mot} <span aria-hidden="true">×</span>
              </Link>
            ))}
            <Link className="b-btn b-btn--quiet" href="/transactions">Tout effacer</Link>
          </div>
        )}
      </form>

      {parMarchand && (
        <section className="b-card" style={{ padding: 16, marginBottom: 16 }}>
          <h2 className="titre-section" style={{ marginTop: 0 }}>{parMarchand.marchand.nom}, mois par mois : {montant(parMarchand.total)} sur 12 mois</h2>
          <p className="b-sub note">Dépense nette (achats moins crédits) des 12 mois qui finissent au dernier mois où il apparaît. <Link href={lien(f, { marchand: undefined, op: undefined })}>Retirer ce marchand du filtre</Link></p>
          <BarresParMois donnees={parMarchand.mois} libelle={`${parMarchand.marchand.nom}, mois par mois`} />
        </section>
      )}

      {choisie && <Correction r={choisie} categories={categories} biens={biens} retour={retour} fermer={lien(fp, { op: undefined })} semblables={nbSemblables(b, choisie.o)} parMois={choisie.o.marchandId && choisie.o.marchandId !== f.marchand ? lien(f, { marchand: choisie.o.marchandId, op: undefined }) : undefined} />}

      {!rows.length && <p className="corps b-muted">Aucune opération ne correspond à ces filtres.</p>}
      {[...parMois.entries()].map(([m, lignes]) => (
        <section key={m}>
          <h2 className="titre-section mois-h">{moisLong(m)}</h2>
          <ul className="ops b-card">
            {lignes.map((r) => (
              <li key={r.o.id} className={sp.op === r.o.id ? 'is-choisie' : undefined}>
                <span className="d note b-muted">{dateCourte(r.o.dateOperation).replace(/ \d{4}$/, '')}</span>
                <span className="x">
                  <Link className="corps tx-lien" href={`${lien(fp, { op: r.o.id })}#op`} scroll={false}>{r.o.descriptionMasquee}</Link>
                  <span className="note b-muted">
                    {r.categorie ?? (r.o.nature === 'transfert' ? 'Transfert' : 'À classer')}
                    {r.bien ? ` · ${r.bien}` : ''} · {r.compte}{r.derniers4 ? ` ··${r.derniers4}` : ''}
                    {SOURCES_UTILES.has(source(r.genre, r.o.regleId)) ? ` · ${source(r.genre, r.o.regleId)}` : ''}
                    {r.o.statut === 'en_attente_decision' ? ' · à vérifier' : ''}
                  </span>
                </span>
                <span className="m b-num">{montant(r.o.montantCents, { decimales: true, signe: true })}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {n > rows.length && (
        <div className="tx-suite">
          <p className="note b-muted">{rows.length} sur {n}.</p>
          <Link className="b-btn b-btn--sec" href={`${lien(f, { n: String(rows.length + PAR_PAGE) })}`} scroll={false}>
            Voir {Math.min(PAR_PAGE, n - rows.length)} de plus
          </Link>
        </div>
      )}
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
  parMois,
}: {
  r: NonNullable<ReturnType<typeof uneOperation>>
  categories: (typeof s.categorie.$inferSelect)[]
  biens: (typeof s.bien.$inferSelect)[]
  retour: string
  fermer: string
  semblables: number
  parMois?: string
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
        {r.marchand && parMois ? <> · <Link href={parMois}>{r.marchand.nom} mois par mois</Link></> : null}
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
