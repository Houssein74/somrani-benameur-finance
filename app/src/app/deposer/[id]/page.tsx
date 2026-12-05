import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Icone, Retour, Tete } from '@/components/ui'
import { Rafraichir } from '@/components/Rafraichir'
import { STATUT, nomLecteur } from '@/components/depot/libelles'
import { documentParId, membre, operationsDuDocument } from '@/lib/requetes'
import { dateCourte, dateHeure, montant } from '@/lib/format'
import type { ControleCompte } from '@/lib/ingestion/controle'
import type { ReleveLu } from '@/lib/ingestion/types'
import { relireDocument, retirerDocument } from '../actions'
import { Message } from '../../reglages/Message'

const $ = (c: number | null) => (c == null ? '—' : montant(c, { decimales: true }))

export default async function Document({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const { id } = await params
  const sp = await searchParams
  const d = documentParId(id)
  if (!d) notFound()
  const st = STATUT[d.statut]
  const lu = d.lu as ReleveLu | null
  const controles = (d.controles ?? []) as ControleCompte[]
  const ops = d.statut === 'publie' ? operationsDuDocument(id) : []
  const ici = `/deposer/${id}`
  return (
    <>
      <Rafraichir actif={d.statut === 'recu' || d.statut === 'en_lecture'} />
      <Retour href="/deposer" libelle="Déposer" />
      <Tete titre={d.nomOriginal} contexte={`${st.mot}${d.raison ? ` · ${d.raison}` : ''}`} />
      <Message {...sp} />
      <div className="b-card">
        <div className="b-rows corps">
          <div><span>Format</span><span>{nomLecteur(d.lecteur) ?? (d.genre === 'pdf' ? 'PDF' : d.genre)}</span></div>
          {d.periodeDebut && <div><span>Période</span><span>{dateCourte(d.periodeDebut)} au {dateCourte(d.periodeFin!)}</span></div>}
          <div><span>Reçu</span><span>{dateHeure(d.recuLe)}{d.deposePar ? `, par ${membre(d.deposePar)?.nom ?? d.deposePar}` : ''}{d.source === 'partage' ? ' (partage)' : ''}</span></div>
          {d.pages != null && <div><span>Pages</span><span className="b-num">{d.pages}</span></div>}
          <div><span>Original</span><span><a href={`/deposer/${id}/original`} target="_blank" rel="noreferrer">Ouvrir</a></span></div>
        </div>
      </div>

      {(lu?.resume || lu?.faits?.length) && (
        <>
          <h2 className="titre-section sec-h">Ce que Claude y a lu</h2>
          <div className="b-card">
            <div className="b-rows corps">
              {lu.resume && <div><span>En bref</span><span>{lu.resume}</span></div>}
              {lu.faits?.map((f, i) => (
                <div key={i}><span>{f.libelle}</span><span className="b-num">{f.valeur}</span></div>
              ))}
            </div>
          </div>
          <p className="note b-muted">Lu par Claude : comparez avec l’original en cas de doute.</p>
        </>
      )}

      {controles.length > 0 && (
        <>
          <h2 className="titre-section sec-h">Contrôle des soldes</h2>
          <div className="b-card tw" style={{ padding: '4px 16px' }}>
            <table className="t">
              <thead><tr><th>Compte</th><th className="n">Ouverture</th><th className="n">Opérations</th><th className="n">Clôture</th><th className="n">Écart</th></tr></thead>
              <tbody>
                {controles.map((c, i) => (
                  <tr key={i}>
                    <td>··{c.derniers4}<span className="note b-muted" style={{ display: 'block' }}>{lu?.comptes[i]?.libelle} · {c.nbOperations} op.</span></td>
                    <td className="n">{$(c.ouvertureCents)}</td>
                    <td className="n">{$(c.sommeCents)}</td>
                    <td className="n">{$(c.clotureCents)}</td>
                    <td className="n">
                      {c.ecartCents == null ? <span className="note b-muted">non contrôlé</span> : c.ecartCents === 0 ? <span className="b-status is-good"><Icone nom="check" />0,00</span> : <span className="b-status is-problem"><Icone nom="alerte" />{$(c.ecartCents)}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {lu?.avertissements.length ? <ul className="note b-muted">{lu.avertissements.map((a, i) => <li key={i}>{a}</li>)}</ul> : null}
        </>
      )}

      <div className="b-actions" style={{ marginTop: 16, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {d.statut === 'a_verifier' && (
          <Link href="/deposer/verifier" className="b-btn b-btn--pri">
            {d.raison === 'Compte inconnu' ? 'Créer ou associer le compte' : 'Décider dans À vérifier'}
          </Link>
        )}
        <form action={relireDocument}>
          <input type="hidden" name="documentId" value={id} />
          <input type="hidden" name="ici" value={ici} />
          <button className="b-btn b-btn--sec" type="submit"><Icone nom="rafraichir" />Relire</button>
        </form>
        {d.statut !== 'retire' && (
          <form action={retirerDocument}>
            <input type="hidden" name="documentId" value={id} />
            <input type="hidden" name="ici" value={ici} />
            <button className="b-btn b-btn--quiet" type="submit">{d.statut === 'publie' ? 'Retirer ses opérations' : 'Mettre de côté'}</button>
          </form>
        )}
      </div>

      {ops.length > 0 && (
        <>
          <h2 className="titre-section sec-h">{ops.length} opérations publiées</h2>
          <ul className="ops b-card">
            {ops.map((r) => (
              <li key={r.o.id}>
                <span className="d note b-muted">{dateCourte(r.o.dateOperation).replace(/ \d{4}$/, '')}</span>
                <span className="x">
                  <span className="corps">{r.o.descriptionMasquee}</span>
                  <span className="note b-muted">{r.categorie ?? 'À classer'} · {r.compte}{r.o.carte4 ? ` ··${r.o.carte4}` : ''}{r.o.groupeTransfert ? ' · apparié' : ''}</span>
                </span>
                <span className="m b-num">{montant(r.o.montantCents, { decimales: true, signe: true })}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  )
}
