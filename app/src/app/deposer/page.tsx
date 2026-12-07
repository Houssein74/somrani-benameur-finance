import Link from 'next/link'
import { Icone, Ligne, Tete } from '@/components/ui'
import { ZoneDepot } from '@/components/ZoneDepot'
import { Rafraichir } from '@/components/Rafraichir'
import { STATUT, nomLecteur } from '@/components/depot/libelles'
import { documents, enCours, nbAVerifier, relevesManquants, type Manque } from '@/lib/requetes'
import { dateCourte, dateHeure } from '@/lib/format'
import { modeDemo } from '@/lib/db'
import type { ReleveLu } from '@/lib/ingestion/types'
import { lireCle } from '@/lib/ia/cle'

function phraseManque(m: Manque) {
  if (m.type === 'aucun') return 'Aucun relevé reçu pour ce compte.'
  if (m.type === 'trou') return `Relevé manquant du ${dateCourte(m.du!)} au ${dateCourte(m.au!)}.`
  return `Relevé attendu vers le ${dateCourte(m.attenduLe!)}, après le ${dateCourte(m.du!)}.`
}

export default async function Deposer({ searchParams }: { searchParams: Promise<{ partage?: string; tout?: string }> }) {
  const sp = await searchParams
  const docs = documents(60)
  const n = enCours()
  const verif = nbAVerifier()
  const manques = relevesManquants()
  const cle = !!lireCle()
  const lus = docs.filter((d) => d.statut !== 'non_lu')
  const nonLus = docs.filter((d) => d.statut === 'non_lu')
  // Audit UI (lot 2) : les 6 derniers dépôts, le reste derrière « Voir tout ». Ceux qui demandent un geste restent visibles.
  const tout = sp.tout === '1'
  const PREMIERS = 6
  const montres = tout ? lus : lus.filter((d, i) => i < PREMIERS || d.statut === 'a_verifier')
  const titre = !docs.length
    ? 'Déposez vos relevés : Boussole en tire la liste de ce qu’elle attend'
    : manques.length
      ? `Il manque ${manques.length} relevé${manques.length > 1 ? 's' : ''}`
      : 'Rien ne manque'
  return (
    <>
      <Rafraichir actif={n > 0} />
      <div className="topline"><span className="note">Déposer</span></div>
      <Tete titre={titre} contexte={n ? `${n} document${n > 1 ? 's' : ''} en lecture.` : 'Les factures et reçus peuvent arriver n’importe quand.'} />
      {sp.partage && <p className="ok-msg" role="status">{sp.partage} fichier(s) reçu(s) par le partage.</p>}

      {manques.length > 0 && (
        <div className="b-card" style={{ padding: '4px 16px', marginBottom: 12 }}>
          {manques.map((m, i) => (
            <div key={i} className="b-file">
              <span className="b-ic" style={{ background: 'var(--watch-soft)', color: 'var(--watch)' }}><Icone nom={m.type === 'attendu' ? 'horloge' : 'alerte'} /></span>
              <div>
                <div className="b-name">{m.compte}</div>
                <div className="b-what">{phraseManque(m)}</div>
              </div>
              <span />
            </div>
          ))}
        </div>
      )}

      <ZoneDepot />
      {modeDemo() && (
        <p className="note b-muted" style={{ marginTop: 8 }}>
          Mode démo : essayez avec <a href="/exemples/releve-exemple.pdf" download>un relevé d’exemple</a> (fictif), puis déposez-le ici.
        </p>
      )}

      <div className="stack" style={{ marginTop: 12 }}>
        <Ligne href="/deposer/verifier" titre="À vérifier" sur="Ils ne comptent pas dans les totaux tant que vous n’avez pas décidé." reponse={verif ? `${verif} cas attend${verif > 1 ? 'ent' : ''} votre décision` : 'Rien à vérifier'} />
      </div>

      <h2 className="titre-section sec-h" id="tous-depots">Derniers dépôts</h2>
      {!lus.length ? (
        <p className="corps b-muted">Vos fichiers apparaîtront ici avec ce que Boussole y a lu.</p>
      ) : (
        <ul className="b-card" style={{ listStyle: 'none', margin: 0, padding: '4px 16px' }}>
          {montres.map((d) => {
            const st = STATUT[d.statut]
            const lu = d.lu as ReleveLu | null
            const comptes = lu?.comptes.filter((c) => c.derniers4).map((c) => `··${c.derniers4}`) ?? []
            const periode = d.periodeDebut && d.periodeDebut !== d.periodeFin ? `, ${dateCourte(d.periodeDebut)} au ${dateCourte(d.periodeFin!)}` : d.dateReleve ? `, ${dateCourte(d.dateReleve)}` : ''
            const quoi = lu
              ? lu.resume
                ? `${lu.resume}${comptes.length ? ` (${comptes.join(', ')})` : ''}`
                : `${nomLecteur(d.lecteur) ?? 'Relevé'}${comptes.length ? ` ${comptes.join(', ')}` : ''}${periode}`
              : `Reçu ${dateHeure(d.recuLe)}`
            return (
              <li key={d.id} className={`b-file${st.classe}`}>
                <span className="b-ic"><Icone nom={st.icone} /></span>
                <div>
                  <Link href={`/deposer/${d.id}`} className="b-name" style={{ color: 'inherit' }}>{d.nomOriginal}</Link>
                  <div className="b-what">{quoi}{d.raison ? <><br />{d.raison}</> : null}</div>
                </div>
                {d.statut === 'a_verifier' ? (
                  <Link href="/deposer/verifier" className="note">{st.mot}</Link>
                ) : (
                  <span className="note b-muted">{st.mot}</span>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {lus.length > montres.length && (
        <Link className="b-btn b-btn--sec b-voir-plus" href="/deposer?tout=1#tous-depots" scroll={false}>
          Voir les {lus.length} dépôts
        </Link>
      )}

      {nonLus.length > 0 && (
        <details className="edit" style={{ marginTop: 12 }}>
          <summary className="more">
            <span>
              <span className="titre-carte" style={{ display: 'block' }}>Gardés, pas encore lus ({nonLus.length})</span>
              <span className="note b-muted" style={{ display: 'block' }}>{cle ? 'Ils attendent : voir la raison de chacun.' : 'Placements, prêts, retraite, captures… Ajoutez la clé Claude dans Réglages › Claude pour qu’ils soient lus.'}</span>
            </span>
            <Icone nom="chevron" />
          </summary>
          <div className="in">
            <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {nonLus.map((d) => (
                <li key={d.id} className="b-file">
                  <span className="b-ic"><Icone nom="info" /></span>
                  <div>
                    <Link href={`/deposer/${d.id}`} className="b-name" style={{ color: 'inherit' }}>{d.nomOriginal}</Link>
                    <div className="b-what">{d.raison}</div>
                  </div>
                  <span />
                </li>
              ))}
            </ul>
          </div>
        </details>
      )}
      <p className="note b-muted" style={{ margin: '12px 0 0' }}>La lecture continue sur le serveur de la maison si vous quittez l’écran.</p>
    </>
  )
}
