// Un élément d'Aujourd'hui : titre, phrase, repères, gestes, et son « pourquoi » avec le calcul du score.
import Link from 'next/link'
import type { ReactNode } from 'react'
import '@/styles/aujourdhui.css'
import { faitAction, ignorerAction } from '@/app/insights/actions'
import { sensDe, type Element, type Sens } from '@/lib/aujourdhui/moteur'
import { DETECTEURS } from '@/lib/aujourdhui/detecteurs'
import { delai } from '@/lib/aujourdhui/dates'
import { montant } from '@/lib/format'

export const NOM_DETECTEUR = Object.fromEntries(DETECTEURS.map((d) => [d.id, d.nom])) as Record<string, string>
export const GENRE = { echeance: 'Échéance', observation: 'Observation', recommandation: 'Recommandation' } as const

/** Ce que dit le montant d'un élément : une économie sur 12 mois, une somme à payer, ou ce qui est en cause. */
export const QUOI: Record<Sens, string> = { gagner: 'sur 12 mois', payer: 'à payer', regler: 'en cause' }

export function Repere({ e, aujourdhui }: { e: Element; aujourdhui: string }) {
  const j = e.c.date ? delai(aujourdhui, e.c.date) : null
  return (
    <div className="auj-meta">
      {j && <span className={`b-chip ${e.c.date! < aujourdhui ? 'b-chip--bad' : e.note.urgence >= 1 ? 'b-chip--watch' : ''}`}>{j.charAt(0).toUpperCase() + j.slice(1)}</span>}
      {!!e.c.effetAnCents && <span className="b-chip">{montant(Math.abs(e.c.effetAnCents))} {QUOI[sensDe(e.c)]}</span>}
      {e.c.confiance < 1 && <span className="b-chip">estimé</span>}
      {e.note.nouveaute === 1 && e.etat == null && <span className="b-chip b-chip--good">nouveau</span>}
    </div>
  )
}

export function Carte({ e, rang, aujourdhui, retour }: { e: Element; rang: number; aujourdhui: string; retour: string }) {
  const urgent = e.c.genre === 'echeance' && e.note.urgence >= 1
  return (
    <article className={`b-item${urgent ? ' is-urgent' : ''}`} aria-labelledby={`el-${rang}`}>
      <span className="b-rank">{rang}</span>
      <div>
        <h3 className="titre-carte" id={`el-${rang}`}>{e.c.titre}</h3>
        <p className="corps">{e.texte}</p>
        <Repere e={e} aujourdhui={aujourdhui} />
        <div className="b-actions">
          {e.c.actions.map((a, i) => (
            <Link key={a.href + i} className={`b-btn ${i === 0 ? (urgent ? 'b-btn--pri' : 'b-btn--sec') : 'b-btn--sec'}`} href={a.href}>
              {a.libelle}
            </Link>
          ))}
          {e.c.fermer && (
            <form action={faitAction}>
              <input type="hidden" name="id" value={e.id} />
              <input type="hidden" name="retour" value={retour} />
              <button className="b-btn b-btn--quiet">{e.c.fermer}</button>
            </form>
          )}
          <form action={ignorerAction}>
            <input type="hidden" name="id" value={e.id} />
            <input type="hidden" name="retour" value={retour} />
            <button className="b-btn b-btn--quiet">Ne plus me montrer ce genre de chose</button>
          </form>
        </div>
      </div>
      <details className="b-why">
        <summary>Pourquoi ?</summary>
        <p style={{ margin: 0 }}>{e.c.pourquoi}</p>
        <details className="b-why calc">
          <summary>Voir le calcul</summary>
          <p style={{ margin: 0 }}>
            Détecteur « {NOM_DETECTEUR[e.c.detecteur]} » · {e.calcul}.{e.redigeParClaude ? ' Phrase rédigée par Claude à partir de ces chiffres.' : ''}
          </p>
        </details>
      </details>
    </article>
  )
}

/** Une des réponses de l'accueil (« Ce mois-ci », « Où on s'en va ») : la question en petit, la réponse en phrase. */
export function Reponse({ sur, id, children }: { sur: string; id: string; children: ReactNode }) {
  return (
    <section className="auj-rep" aria-labelledby={id}>
      <h2 className="auj-rep-sur note" id={id}>
        {sur}
      </h2>
      {children}
    </section>
  )
}
