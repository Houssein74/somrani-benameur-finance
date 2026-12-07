// Pièces communes des écrans d'analyse : chiffres clés, rangées de montants, barres horizontales, jauge de budget.
import Link from 'next/link'
import type { ReactNode } from 'react'
import { montant } from '@/lib/format'
import { lienOperations, type Ensemble, type Mesure } from '@/lib/ensemble'
import { LIGNES_DU_PONT, type LignePont } from '@/lib/ledger/definitions'
import { Comparatif, Etiquette, Fiabilite, Icone } from './ui'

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
/** `parMois` : la moyenne par mois à côté du total, divisée par `nbMois` (les mois mesurés, 12 par défaut). */
export function Barres({ lignes, max = 10, parMois = false, nbMois = 12, couleur = 'var(--data)' }: { lignes: { cle: string; nom: ReactNode; cents: number; note?: ReactNode; lien?: string }[]; max?: number; parMois?: boolean; nbMois?: number; couleur?: string }) {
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
            {parMois && <span className="note b-muted"> · {montant(Math.round(l.cents / Math.max(1, nbMois)))}/mois</span>}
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

// Chiffres mesurés (C2) : ce qui sépare les revenus moins les dépenses de ce qui est entré moins sorti, et les mois en chiffres.

const LIEN_PONT: Partial<Record<LignePont, string>> = { capital: 'capital', epargne: 'epargne', transfert: 'transfert', 'non-classe': 'aucune' }

/**
 * « Comprendre l'écart » : revenus, dépenses, puis chaque ligne qui sépare « revenus moins dépenses » de « entré moins
 * sorti », au cent près. Chaque ligne tirée des relevés mène à ses opérations.
 */
export function PontFlux({ e }: { e: Ensemble }) {
  const { total } = e
  const lien = (f: Parameters<typeof lienOperations>[0]) => lienOperations({ du: e.periode.debut, au: e.periode.fin, ...f })
  return (
    <>
      <Rangees
        lignes={[
          { cle: 'rev', gauche: <Link href={lien({ nature: 'revenu' })}>Revenus</Link>, droite: montant(total.revenus) },
          { cle: 'dep', gauche: <><Link href={lien({ nature: 'depenses' })}>Dépenses</Link>, intérêts compris{e.interetsEstimes && <> <Etiquette type="estime" /></>}</>, droite: montant(-total.depenses) },
          { cle: 'res', gauche: <b>Revenus moins dépenses</b>, droite: <b>{montant(total.resultat, { signe: true })}</b> },
          ...e.pont.map((l) => ({ cle: l.cle, gauche: LIEN_PONT[l.cle] ? <Link href={lien({ nature: LIEN_PONT[l.cle] })}>{LIGNES_DU_PONT[l.cle]}</Link> : LIGNES_DU_PONT[l.cle], droite: montant(l.cents, { signe: true }) })),
        ]}
        total={total.flux}
        signe
        libelleTotal="Entré moins sorti, comptes chèques, cartes et marge"
      />
      <p className="note b-muted" style={{ marginBottom: 0 }}>
        Le capital remboursé et l’épargne ne sont pas des dépenses : ils enrichissent la famille. Mais cet argent sort quand même de vos comptes, c’est pourquoi le chiffre du haut les compte.
        {e.pont.some((l) => l.cle === 'non-classe') && <> Les mouvements pas encore classés se règlent dans <Link href="/classer">À classer</Link>.</>}
      </p>
    </>
  )
}

/** Les mois en chiffres, chacun menant à ses opérations ; un mois incomplet ou sans relevé le dit. */
export function MoisEnChiffres({ e }: { e: Ensemble }) {
  // Audit UI (lots 2 et 3) : un vrai tableau, un mois par ligne, même sur téléphone ; une seule colonne de solde,
  // « Entré moins sorti », le même mot que le titre et le graphique. « Revenus moins dépenses » est expliqué dans « Comprendre l'écart ».
  return (
    <div className="b-mois-wrap">
      <table className="b-mois-table">
        <thead>
          <tr>
            <th scope="col">Mois</th>
            <th scope="col">Revenus</th>
            <th scope="col">Dépenses</th>
            <th scope="col">Entré moins sorti</th>
          </tr>
        </thead>
        <tbody>
          {e.parMois.map((m) => (
            <tr key={m.mois} className={m.etat !== 'complet' ? 'is-incomplet' : undefined}>
              <th scope="row">
                <Link href={lienOperations({ mois: m.mois })}>{moisCourt(m.mois)}</Link>
                {m.etat !== 'complet' && <span className="note b-muted mesure-etat">{m.etat === 'vide' ? 'pas de relevé' : 'incomplet'}</span>}
              </th>
              {m.etat === 'vide' ? (
                <><td>—</td><td>—</td><td>—</td></>
              ) : (
                <>
                  <td className="b-num">{montant(m.revenus)}</td>
                  <td className="b-num">{montant(m.depenses)}</td>
                  <td className="b-num"><b>{montant(m.flux, { signe: true })}</b></td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const MOIS_COURT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juill.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']
/** « nov. 2026 » : les tableaux tiennent sur un téléphone. */
export const moisCourt = (m: string) => `${MOIS_COURT[Number(m.slice(5, 7)) - 1]}\u00a0${m.slice(0, 4)}`

/** Un total ramené au mois : divisé par les mois mesurés, jamais par 12 s'il en manque. */
export const parMoisMesure = (cents: number, m: Pick<Mesure, 'moisMesures'>) => Math.round(cents / Math.max(1, m.moisMesures))

/** La mention de fiabilité d'un chiffre vedette mesuré, quand la couverture des relevés est connue. */
export function FiabiliteMesure({ m }: { m: Pick<Mesure, 'resume'> }) {
  return m.resume ? <Fiabilite resume={m.resume} /> : null
}
