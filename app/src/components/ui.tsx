// Petits composants du système de design Boussole, en React.
import Link from 'next/link'
import type { ReactNode } from 'react'
import { ICONES, type NomIcone } from './icones'

export function Icone({ nom, titre }: { nom: NomIcone; titre?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden={titre ? undefined : true} role={titre ? 'img' : undefined} aria-label={titre} dangerouslySetInnerHTML={{ __html: ICONES[nom] }} />
  )
}

const TAGS = { provisoire: ['provisoire', 'horloge'], estime: ['estimé', 'environ'], exemple: ['exemple', 'exemple'] } as const

/** Les trois étiquettes aux mots fixes : provisoire, estimé, exemple. */
export function Etiquette({ type }: { type: keyof typeof TAGS }) {
  const [mot, icone] = TAGS[type]
  return (
    <span className={`b-tag b-tag--${type}`}>
      <Icone nom={icone} />
      {mot}
    </span>
  )
}

/** L'en-tête d'un écran : la conclusion en titre ; `sur` rappelle la question à laquelle elle répond. */
export function Tete({ titre, chiffre, contexte, enHaut, sur }: { titre: ReactNode; chiffre?: ReactNode; contexte?: ReactNode; enHaut?: ReactNode; sur?: ReactNode }) {
  return (
    <>
      {enHaut}
      <header className="b-head" style={{ paddingTop: 6 }}>
        {sur && <p className="note b-muted b-head-sur">{sur}</p>}
        <h1 className="titre-ecran">{titre}</h1>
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
        {sur && <span className="note b-muted" style={{ display: 'block' }}>{sur}</span>}
        <span className="titre-carte" style={{ display: 'block' }}>{titre}</span>
        {reponse && <span className="ans">{reponse}</span>}
        {note && <span className="note b-muted" style={{ display: 'block', marginTop: 2 }}>{note}</span>}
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
      <span className="b-num">{r.courte}</span>
      {r.etiquette && <Etiquette type={r.etiquette} />}
    </span>
  )
}
