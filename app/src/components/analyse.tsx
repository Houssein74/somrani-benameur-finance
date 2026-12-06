// Pièces communes des écrans d'analyse : chiffres clés, rangées de montants, barres horizontales, jauge de budget.
import Link from 'next/link'
import type { ReactNode } from 'react'
import { montant } from '@/lib/format'
import { Icone } from './ui'

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
export const moisLong = (m: string) => `${MOIS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`
export const periodeTexte = (p: { debut: string; fin: string }) => `De ${moisLong(p.debut)} à ${moisLong(p.fin)}`

export function Kpis({ children }: { children: ReactNode }) {
  return <div className="kpis">{children}</div>
}

export function Kpi({ titre, valeur, note, ton }: { titre: string; valeur: ReactNode; note?: ReactNode; ton?: 'bon' | 'mauvais' }) {
  return (
    <div className="b-card kpi">
      <span className="note b-muted">{titre}</span>
      {/* Système de design : la couleur de sens vient toujours avec un signe ou une icône. */}
      <b className={`b-num${ton ? (ton === 'bon' ? ' kpi-bon' : ' kpi-mauvais') : ''}`}>
        {ton === 'mauvais' && <Icone nom="alerte" titre="à surveiller" />}
        {valeur}
      </b>
      {note && <span className="note b-muted">{note}</span>}
    </div>
  )
}

export type Rangee = { cle: string; gauche: ReactNode; droite: ReactNode }

export function Rangees({ lignes, total, libelleTotal, signe }: { lignes: Rangee[]; total?: number | ReactNode; libelleTotal?: ReactNode; signe?: boolean }) {
  return (
    <div className="b-rows">
      {lignes.map((l) => (
        <div key={l.cle}>
          <span>{l.gauche}</span>
          <span className="b-num">{l.droite}</span>
        </div>
      ))}
      {total != null && (
        <div className="is-total">
          <span>{libelleTotal}</span>
          <span className="b-num">{typeof total === 'number' ? montant(total, { signe }) : total}</span>
        </div>
      )}
    </div>
  )
}

/** Barres horizontales, de la plus grande à la plus petite ; au-delà de `max` lignes, le reste est regroupé. */
export function Barres({ lignes, max = 10, parMois = false, couleur = 'var(--data)' }: { lignes: { cle: string; nom: ReactNode; cents: number; note?: ReactNode; lien?: string }[]; max?: number; parMois?: boolean; couleur?: string }) {
  const gardes = lignes.slice(0, max)
  const reste = lignes.slice(max)
  if (reste.length) gardes.push({ cle: 'autres', nom: `${reste.length} autres`, cents: reste.reduce((x, l) => x + l.cents, 0) })
  const haut = Math.max(1, ...gardes.map((l) => l.cents))
  return (
    <div className="g-rows">
      {gardes.map((l) => (
        <div className="g-row" key={l.cle}>
          <span className="g-lab">
            {l.lien ? <Link href={l.lien}>{l.nom}</Link> : l.nom}
            {l.note && <span className="note b-muted" style={{ display: 'block' }}>{l.note}</span>}
          </span>
          <span className="g-val">
            {montant(l.cents)}
            {parMois && <span className="note b-muted"> · {montant(Math.round(l.cents / 12))}/mois</span>}
          </span>
          <span className="g-track" aria-hidden>
            <span className="g-bar" style={{ width: `${(Math.max(0, l.cents) / haut) * 100}%`, background: couleur }} />
          </span>
        </div>
      ))}
    </div>
  )
}

/** Jauge de budget : la barre noire marque le budget ; au-delà, la barre passe au rouge. */
export function Jauge({ nom, depense, budget, note, rythme, depasse: force }: { nom: ReactNode; depense: number; budget: number; note?: ReactNode; rythme?: number; depasse?: boolean }) {
  const echelle = Math.max(budget * 1.25, depense, 1)
  const depasse = force ?? depense > budget
  // Pendant le mois : comparé à la part du mois écoulée.
  const enAvance = rythme != null && depense > budget * rythme * 1.15
  return (
    <div className="g-row b-jauge">
      <span className="g-lab">
        {nom}
        {note && <span className="note b-muted" style={{ display: 'block' }}>{note}</span>}
      </span>
      <span className="g-val">
        {montant(depense)}
        {budget > 0 && <span className="note b-muted"> / {montant(budget)} · {Math.round((depense / budget) * 100)} %</span>}
        {budget > 0 && (depasse || enAvance) && (
          <span className="b-status is-problem jauge-mot">
            <Icone nom="alerte" />
            {depasse ? `dépassé de ${montant(Math.max(0, depense - budget))}` : 'en avance sur le mois'}
          </span>
        )}
      </span>
      <span className="g-track" aria-hidden>
        <span className={`g-bar${depasse || enAvance ? ' is-problem' : ''}`} style={{ width: `${(depense / echelle) * 100}%`, background: depasse || enAvance ? undefined : 'var(--data)' }} />
        {budget > 0 && <span className="b-jauge-cible" style={{ left: `${(budget / echelle) * 100}%` }} />}
        {rythme != null && <span className="b-jauge-rythme" style={{ left: `${((budget * rythme) / echelle) * 100}%` }} />}
      </span>
    </div>
  )
}

export function Section({ titre, sous, children, id }: { titre: ReactNode; sous?: ReactNode; children: ReactNode; id?: string }) {
  return (
    <section className="b-card" style={{ marginBottom: 16 }} id={id}>
      <h2 className="titre-section">{titre}</h2>
      {sous && <p className="b-sub note">{sous}</p>}
      {children}
    </section>
  )
}
