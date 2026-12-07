import Link from 'next/link'
import { Retour, Tete, Vide } from '@/components/ui'
import { casOuverts, comptes, membres } from '@/lib/requetes'
import { dateHeure } from '@/lib/format'
import { associerCompteDepuisCas, creerCompteDepuisCas, publierMalgreEcart, relireDocument, retirerDocument } from '../actions'
import { Message } from '../../reglages/Message'

const TYPES: Record<string, string> = {
  cheques: 'Chèques', carte: 'Carte de crédit', marge: 'Marge de crédit', hypotheque: 'Hypothèque', pret: 'Prêt',
  reer: 'REER', cri: 'CRI', celi: 'CELI', reee: 'REEE', courtage: 'Courtage (non enregistré)', rente: 'Rente',
}
const INSTITUTION: Record<string, string> = { BN: 'Banque Nationale', RBC: 'RBC' }
const ICI = '/deposer/verifier'

function nomPropose(libelle: string, type: string) {
  if (type === 'carte') return libelle
  // Placements : le nom lu sur le document (« Régime d'acquisition d'actions (REER) »…).
  if (['reer', 'celi', 'reee', 'cri', 'courtage', 'rente'].includes(type)) return libelle
  if (type === 'hypotheque') return 'Prêt hypothécaire'
  if (type === 'marge') return 'Marge de crédit'
  if (/EPARGNE/i.test(libelle)) return 'Épargne'
  return 'Chèques'
}

function Doc({ id, ici = ICI }: { id: string; ici?: string }) {
  return (
    <>
      <input type="hidden" name="documentId" value={id} />
      <input type="hidden" name="ici" value={ici} />
    </>
  )
}

export default async function AVerifier({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const sp = await searchParams
  const cas = casOuverts()
  const cs = comptes()
  const mbs = membres()
  return (
    <>
      <Retour href="/deposer" libelle="Déposer" />
      <Tete titre={cas.length ? `${cas.length} cas attend${cas.length > 1 ? 'ent' : ''} votre décision` : 'Rien à vérifier'} contexte="Les opérations d’un document retenu ne comptent pas tant que vous n’avez pas décidé." />
      <Message {...sp} />
      {!cas.length && <Vide icone="check" titre="Tout est tranché" texte="Quand Boussole ne peut pas décider seule, le cas apparaît ici, avec ce qu’elle a lu." />}
      <div className="stack">
        {cas.map(({ c, doc }) => {
          const donnees = (c.donnees ?? {}) as { derniers4?: string; type?: string; institution?: string; libelle?: string }
          return (
            <article key={c.id} className="b-card form">
              <div>
                <h2 className="titre-carte" style={{ margin: 0 }}>{c.titre}</h2>
                {c.detail && <p className="corps b-muted" style={{ margin: '4px 0 0' }}>{c.detail}</p>}
                {doc && (
                  <p className="note b-muted" style={{ margin: '4px 0 0' }}>
                    <Link href={`/deposer/${doc.id}`}>{doc.nomOriginal}</Link>, reçu {dateHeure(doc.recuLe)}
                  </p>
                )}
              </div>

              {c.type === 'compte_inconnu' && (
                <>
                  <form action={creerCompteDepuisCas} className="form">
                    <input type="hidden" name="cas" value={c.id} />
                    <input type="hidden" name="ici" value={ICI} />
                    <input type="hidden" name="derniers4" value={donnees.derniers4 ?? ''} />
                    <div className="duo">
                      <label className="champ"><span>Institution</span><input className="inp" name="institution" defaultValue={INSTITUTION[donnees.institution ?? ''] ?? donnees.institution ?? ''} required /></label>
                      <label className="champ"><span>Nom</span><input className="inp" name="nom" defaultValue={nomPropose(donnees.libelle ?? '', donnees.type ?? '')} required /></label>
                    </div>
                    <div className="duo">
                      <label className="champ"><span>Type</span>
                        <select className="inp" name="type" defaultValue={donnees.type ?? 'cheques'}>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                      </label>
                      <label className="champ"><span>Titulaire</span>
                        <select className="inp" name="titulaire" defaultValue=""><option value="">Commun</option>{mbs.map((m) => <option key={m.id} value={m.id}>{m.nom}</option>)}</select>
                      </label>
                    </div>
                    <div className="b-actions"><button className="b-btn b-btn--pri" type="submit">{donnees.derniers4 ? `Créer le compte ··${donnees.derniers4} et publier` : 'Créer le compte et publier'}</button></div>
                  </form>
                  {cs.length > 0 && (
                    <form action={associerCompteDepuisCas} className="form">
                      <input type="hidden" name="cas" value={c.id} />
                      <input type="hidden" name="ici" value={ICI} />
                      <label className="champ"><span>Ou c’est un compte déjà saisi</span>
                        <select className="inp" name="compteId" defaultValue="">
                          <option value="" disabled>Choisir un compte</option>
                          {cs.map((r) => <option key={r.c.id} value={r.c.id}>{r.c.institution} {r.c.nom}{r.c.derniers4 ? ` ··${r.c.derniers4}` : ''}</option>)}
                        </select>
                      </label>
                      <div className="b-actions"><button className="b-btn b-btn--sec" type="submit">Associer et publier</button></div>
                    </form>
                  )}
                </>
              )}

              {c.type === 'solde' && doc && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <form action={relireDocument}><Doc id={doc.id} /><button className="b-btn b-btn--sec" type="submit">Relire</button></form>
                  <form action={publierMalgreEcart}><input type="hidden" name="cas" value={c.id} /><input type="hidden" name="ici" value={ICI} /><button className="b-btn b-btn--sec" type="submit">Publier malgré l’écart</button></form>
                  <form action={retirerDocument}><Doc id={doc.id} /><button className="b-btn b-btn--quiet" type="submit">Mettre de côté</button></form>
                </div>
              )}

              {(c.type === 'lecture' || c.type === 'doublon') && doc && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <form action={relireDocument}><Doc id={doc.id} /><button className="b-btn b-btn--sec" type="submit">Relire</button></form>
                  <form action={retirerDocument}><Doc id={doc.id} /><button className="b-btn b-btn--quiet" type="submit">Mettre de côté</button></form>
                </div>
              )}
            </article>
          )
        })}
      </div>
    </>
  )
}
