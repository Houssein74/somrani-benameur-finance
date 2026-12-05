// Commandes Amazon : le détail des achats en ligne, apparié aux débits de vos cartes (un débit par expédition).
import Link from 'next/link'
import { Retour, Tete, Vide } from '@/components/ui'
import { Kpi, Kpis } from '@/components/analyse'
import { ChoixBien, Panneau } from '@/components/documents'
import { bd } from '@/lib/db'
import * as s from '@/lib/db/schema'
import { commandes } from '@/lib/documents/amazon-ecran'
import { dateCourte, montant } from '@/lib/format'
import { categories } from '@/lib/requetes'
import { eq } from 'drizzle-orm'
import { Message } from '../../reglages/Message'
import { articleAction, separerAction } from './actions'

export const dynamic = 'force-dynamic'

const m2 = (c: number) => montant(c, { decimales: true })
const APPARIE: Record<string, [string, string]> = { oui: ['débit trouvé', 'b-chip--good'], partiel: ['en partie', 'b-chip--watch'], non: ['débit pas trouvé', ''] }

export default async function Amazon({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string; tout?: string }> }) {
  const sp = await searchParams
  const t = bd()
  const { commandes: liste, retours } = commandes(t)
  const cats = categories().filter((c) => c.nature === 'depense')
  const biens = t.select().from(s.bien).where(eq(s.bien.actif, true)).all()
  const etiquettes = t.select().from(s.etiquette).where(eq(s.etiquette.fiscale, true)).all()
  if (!liste.length)
    return (
      <>
        <Retour href="/transactions/factures" libelle="Factures et contrats" />
        <Vide
          titre="Aucune commande Amazon"
          texte="Demandez l’historique de vos commandes sur Amazon.ca (Compte › Demander vos données › Votre historique de commandes), puis déposez le fichier CSV reçu, une ou deux fois par an. Le fichier des retours se dépose aussi. Rien n’est créé : les articles enrichissent les débits de vos cartes."
          action={<Link className="b-btn b-btn--pri" href="/deposer">Déposer le fichier</Link>}
        />
      </>
    )
  const montres = sp.tout ? liste : liste.slice(0, 40)
  const apparies = liste.filter((c) => c.apparie === 'oui').length
  return (
    <>
      <Retour href="/transactions/factures" libelle="Factures et contrats" />
      <Tete titre="Commandes Amazon" contexte="Amazon débite chaque expédition à part. Une commande est reliée à ses débits au cent près, 0 à 7 jours après l’expédition ; ce qui ne s’apparie pas reste « Achats en ligne », sans rien bloquer." />
      <Message ok={sp.ok} erreur={sp.erreur} />
      <Kpis>
        <Kpi titre="Commandes" valeur={String(liste.length)} note={`${montant(liste.reduce((x, c) => x + c.total, 0))} en tout`} />
        <Kpi titre="Débits trouvés" valeur={`${apparies} sur ${liste.length}`} note="au cent près" />
        <Kpi titre="Retours sans remboursement" valeur={String(retours.length)} note="21 jours après le retour" ton={retours.length ? 'mauvais' : undefined} />
      </Kpis>
      {retours.length > 0 && (
        <div className="b-card doc-alerte is-mauvais">
          <b>Retour sans remboursement</b>{' '}
          <span className="corps">{retours.map((r) => `${r.article.slice(0, 60)} (${m2(r.montantCents)}), retourné le ${dateCourte(r.dateRetour)}`).join(' ; ')}. Vérifiez auprès d’Amazon.</span>
        </div>
      )}
      <Panneau titre="Les plus récentes d’abord" sous="Pour chaque article : une catégorie, un bien (chalet, logement loué) et une étiquette fiscale, si utile. « Séparer » coupe ensuite le débit selon les catégories de ses articles.">
        {montres.map((c) => {
          const [mot, classe] = APPARIE[c.apparie]
          const ancre = `c-${c.commande.replace(/[^A-Za-z0-9-]/g, '')}`
          return (
            <details key={c.id} className="doc-details" id={ancre}>
              <summary>
                <span className="corps">{dateCourte(c.date)} · {c.articles.length} article{c.articles.length > 1 ? 's' : ''}{c.articles[0] ? ` : ${c.articles[0].article.slice(0, 50)}${c.articles.length > 1 ? '…' : ''}` : ''}</span>
                <b className="b-num">{m2(c.total)}</b>
                <span className={`b-chip ${classe}`}>{mot}</span>
              </summary>
              <p className="note b-muted">Commande {c.commande}{c.operations.length ? ` · débit${c.operations.length > 1 ? 's' : ''} : ` : ''}{c.operations.map((o, i) => <span key={o.id}>{i ? ', ' : ''}<Link href={`/transactions?op=${encodeURIComponent(o.id)}#op`}>{dateCourte(o.date)} {m2(-o.cents)}</Link>{o.statut === 'ventile' ? ' (séparé)' : ''}</span>)}</p>
              {c.articles.map((a) => (
                <form key={a.id} action={articleAction} className="doc-form">
                  <input type="hidden" name="id" value={a.id} />
                  <input type="hidden" name="ancre" value={ancre} />
                  <span className="corps" style={{ flex: '1 1 240px' }}>
                    {a.quantite > 1 ? `${a.quantite} × ` : ''}{a.article}
                    <span className="note b-muted"> {m2(a.prixCents + a.taxesCents)}{a.expedition ? ` · expédié le ${dateCourte(a.expedition)}` : ''}{a.rembourseCents ? ` · remboursé ${m2(a.rembourseCents)}${a.rembourseLe ? ` le ${dateCourte(a.rembourseLe)}` : ''}` : ''}</span>
                  </span>
                  <select className="inp" name="categorie" defaultValue={a.categorieId ?? ''} aria-label="Catégorie">
                    <option value="">Catégorie du débit</option>
                    {cats.map((x) => <option key={x.id} value={x.id}>{x.nom}</option>)}
                  </select>
                  <ChoixBien biens={biens} valeur={a.bienId ?? 'famille'} />
                  <select className="inp" name="etiquette" defaultValue={a.etiquetteId ?? ''} aria-label="Étiquette fiscale">
                    <option value="">Sans étiquette fiscale</option>
                    {etiquettes.map((x) => <option key={x.id} value={x.id}>{x.nom}</option>)}
                  </select>
                  <label className="note">Retourné le<input className="inp" type="date" name="retour" defaultValue={a.retourneLe ?? ''} /></label>
                  <button className="b-btn b-btn--quiet" type="submit">Enregistrer</button>
                </form>
              ))}
              {c.operations.filter((o) => o.statut === 'actif').map((o) => (
                <form key={o.id} action={separerAction} className="doc-form">
                  <input type="hidden" name="op" value={o.id} />
                  <input type="hidden" name="ancre" value={ancre} />
                  <button className="b-btn b-btn--quiet" type="submit">Séparer le débit du {dateCourte(o.date)} selon ses articles</button>
                </form>
              ))}
            </details>
          )
        })}
        {liste.length > montres.length && <p className="note"><Link href="/transactions/amazon?tout=1">Voir les {liste.length} commandes</Link></p>}
      </Panneau>
    </>
  )
}
