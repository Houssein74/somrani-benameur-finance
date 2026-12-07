// Petits composants du système de design Boussole, en React.
import Link from 'next/link'
import type { ReactNode } from 'react'
import { ICONES, type NomIcone } from './icones'
import type { ResumeCouverture } from '@/lib/couverture'
import { basculerReleveSansObjet } from '@/app/reglages/actions'
import { nomMoisAnnee, typo } from '@/lib/format'

export function Icone({ nom, titre }: { nom: NomIcone; titre?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden={titre ? undefined : true} role={titre ? 'img' : undefined} aria-label={titre} dangerouslySetInnerHTML={{ __html: ICONES[nom] }} />
  )
}

import { Etiquette } from './etiquette'
export { Etiquette }

/** L'en-tête d'un écran : la conclusion en titre ; `sur` rappelle la question à laquelle elle répond. */
export function Tete({ titre, chiffre, contexte, enHaut, sur }: { titre: ReactNode; chiffre?: ReactNode; contexte?: ReactNode; enHaut?: ReactNode; sur?: ReactNode }) {
  return (
    <>
      {enHaut}
      <header className="b-head" style={{ paddingTop: 6 }}>
        {sur && <p className="note b-muted b-head-sur">{typo(sur)}</p>}
        <h1 className="titre-ecran">{typo(titre)}</h1>
        {chiffre && <div className="b-fig">{chiffre}</div>}
        {contexte && <p className="b-ctx note">{contexte}</p>}
      </header>
    </>
  )
}

export function Ligne({ href, titre, sur, reponse, note, desactivee }: { href?: string; titre: ReactNode; sur?: ReactNode; reponse?: ReactNode; note?: ReactNode; desactivee?: boolean }) {
  const corps = (
    <>
      <span>
        {sur && <span className="note b-muted" style={{ display: 'block' }}>{typo(sur)}</span>}
        <span className="titre-carte" style={{ display: 'block' }}>{typo(titre)}</span>
        {reponse && <span className="ans">{typo(reponse)}</span>}
        {note && <span className="note b-muted" style={{ display: 'block', marginTop: 2 }}>{typo(note)}</span>}
      </span>
      {!desactivee && <Icone nom="chevron" />}
    </>
  )
  if (!href || desactivee) return <div className="more" aria-disabled={desactivee ? true : undefined}>{corps}</div>
  return <Link className="more" href={href}>{corps}</Link>
}

export function Retour({ href, libelle }: { href: string; libelle: string }) {
  return (
    <div className="topline">
      <Link className="back" href={href}>
        <Icone nom="retour" />
        {libelle}
      </Link>
    </div>
  )
}

/** État vide : ce qui manque et l'action qui le remplit. */
export function Vide({ titre, texte, action, icone = 'vide' }: { titre: string; texte: ReactNode; action?: ReactNode; icone?: NomIcone }) {
  return (
    <div className="b-state">
      <Icone nom={icone} />
      <h2 className="titre-section">{titre}</h2>
      <p className="corps b-muted">{texte}</p>
      {action}
    </div>
  )
}

/** La réponse du jour d'une ligne de sommaire (option A) : courte, avec son étiquette et, s'il le faut, une icône d'alerte. */
export function ReponseDuJour({ r }: { r: { courte: string; etiquette?: 'provisoire' | 'estime'; attention?: boolean } | null | undefined }) {
  if (!r) return null
  return (
    <span className={`reponse-jour${r.attention ? ' is-attention' : ''}`}>
      {r.attention && <Icone nom="alerte" titre="à regarder" />}
      <span className="b-num">{typo(r.courte)}</span>
      {r.etiquette && <Etiquette type={r.etiquette} simple />}
    </span>
  )
}

/**
 * Mention de fiabilité sous un chiffre vedette : un mot et une icône, qui s'ouvrent sur ce qui manque et un lien vers Déposer.
 * `resume` vient de `resumeCouverture` (lib/couverture.ts).
 */
export function Fiabilite({ resume }: { resume: ResumeCouverture }) {
  const complet = resume.phrase === 'complet'
  if (complet)
    return (
      <p className="b-fiab is-ok note">
        <Icone nom="check" />
        <span>{resume.total === 1 ? 'Relevés complets ce mois-là' : `Relevés complets sur ${resume.total} mois`}</span>
      </p>
    )
  return (
    <details className="b-fiab is-manque note">
      <summary>
        <Icone nom="alerte" />
        <span>{resume.manquants.some((m) => !m.attendu) || resume.mesures < resume.total ? 'Incomplet' : 'En attente'} : {resume.phrase}</span>
      </summary>
      <div className="b-fiab-corps">
        {resume.manquants.length > 0 && (
          <ul>
            {resume.manquants.map((m) => (
              <li key={`${m.mois}-${m.compte}`}>
                {m.compte}, {nomMoisAnnee(m.mois)}
                {m.attendu ? ' : relevé pas encore dû' : ''}
                {!m.attendu && m.compteId && (
                  <form action={basculerReleveSansObjet} className="b-fiab-sans">
                    <input type="hidden" name="compteId" value={m.compteId} />
                    <input type="hidden" name="mois" value={m.mois} />
                    <input type="hidden" name="inexistant" value="1" />
                    <button type="submit">Ce relevé n’existe pas</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
        {resume.mesures < resume.total && (
          <p>
            {resume.total - resume.mesures} mois sans aucun relevé : les moyennes portent sur {resume.mesures} mois.
          </p>
        )}
        {resume.manquants.some((m) => !m.attendu && m.compteId) && <p className="note b-muted">Une carte peu utilisée n’a pas de relevé les mois sans opération : dites-le, et le mois ne manque plus (à rétablir dans Réglages › Comptes).</p>}
        <Link href="/deposer">{resume.manquants.some((m) => !m.attendu) ? 'Déposer les relevés qui manquent' : 'Déposer un relevé dès qu’il arrive'}</Link>
      </div>
    </details>
  )
}

/** Une ligne d'un comparatif : un libellé, une valeur par colonne, et l'écart s'il y a lieu. */
export type LigneComparatif = { libelle: ReactNode; valeurs: ReactNode[]; ecart?: ReactNode }

/**
 * Comparaison de deux (ou quelques) colonnes : un tableau au-dessus de 600 px, une pile de lignes en dessous
 * (libellé, puis chaque colonne nommée et l'écart). Jamais de défilement horizontal.
 */
export function Comparatif({ colonnes, lignes, titre, ecart = 'Écart' }: { colonnes: ReactNode[]; lignes: LigneComparatif[]; titre?: ReactNode; ecart?: ReactNode }) {
  const avecEcart = lignes.some((l) => l.ecart != null)
  return (
    <div className="b-comp">
      <table className="b-comp-table">
        {titre && <caption>{titre}</caption>}
        <thead>
          <tr>
            <th scope="col">
              <span className="b-sr">Ligne</span>
            </th>
            {colonnes.map((c, i) => (
              <th scope="col" key={i}>{c}</th>
            ))}
            {avecEcart && <th scope="col">{ecart}</th>}
          </tr>
        </thead>
        <tbody>
          {lignes.map((l, i) => (
            <tr key={i}>
              <th scope="row">{l.libelle}</th>
              {l.valeurs.map((v, j) => (
                <td key={j} className="b-num">{v}</td>
              ))}
              {avecEcart && <td className="b-num">{l.ecart ?? ''}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="b-comp-pile">
        {titre && <p className="titre-carte">{titre}</p>}
        {lignes.map((l, i) => (
          <div className="b-comp-ligne" key={i}>
            <p className="b-comp-lib">{l.libelle}</p>
            <dl>
              {l.valeurs.map((v, j) => (
                <div key={j}>
                  <dt>{colonnes[j]}</dt>
                  <dd className="b-num">{v}</dd>
                </div>
              ))}
              {l.ecart != null && (
                <div className="is-ecart">
                  <dt>{ecart}</dt>
                  <dd className="b-num">{l.ecart}</dd>
                </div>
              )}
            </dl>
          </div>
        ))}
      </div>
    </div>
  )
}

/** Dépliable accessible pour le calcul d'un chiffre en quelques lignes, ou le lien vers ses opérations. */
export function DouVient({ titre = 'D’où vient ce chiffre ?', children, ouvert }: { titre?: ReactNode; children: ReactNode; ouvert?: boolean }) {
  return (
    <details className="b-douvient" open={ouvert}>
      <summary>{titre}</summary>
      <div className="b-douvient-corps">{children}</div>
    </details>
  )
}

export { ChampMois } from './champ-mois'
