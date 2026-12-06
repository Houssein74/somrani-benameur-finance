// La vue d'ensemble en tuiles : chaque bloc résume un écran et y mène (spec, Vue d'ensemble).
import Link from 'next/link'
import type { ReactNode } from 'react'
import { Icone } from './ui'
import { bd } from '@/lib/db'
import { montant } from '@/lib/format'
import { budgets, compteDeResultat, dettes, historiqueValeurNette, objectifBien, revenusAttendus, type LigneBudget } from '@/lib/analyses'
import type { Ensemble } from '@/lib/ensemble'
import { tresorerie } from '@/lib/tresorerie'
import { construireBase } from '@/lib/simulateur/base'
import { lancer } from '@/lib/simulateur/moteur'
import { preReglages } from '@/lib/simulateur/scenarios'
import { dateCourte } from '@/lib/format'

function Tuile({ href, titre, children }: { href: string; titre: string; children: ReactNode }) {
  return (
    <Link href={href} className="b-card b-tuile">
      <span className="b-tuile-t">{titre} <span aria-hidden>›</span></span>
      {children}
    </Link>
  )
}
const R = ({ g, d }: { g: ReactNode; d: ReactNode }) => (
  <span className="b-tuile-r"><span>{g}</span><b className="b-num">{d}</b></span>
)

/** Une ligne de budget : un budget annuel se compare depuis le début de sa période, à son enveloppe de la période. */
const partBudget = (l: LigneBudget) => (l.periode === 'an' ? { depense: l.depenseDepuis ?? l.depense, enveloppe: l.enveloppePeriode ?? l.montant } : { depense: l.depense, enveloppe: l.montant })

export function Tuiles({ e }: { e: Ensemble }) {
  const t = bd()
  const vn = historiqueValeurNette(t)
  const ds = dettes(t)
  const bu = budgets(t)
  const ch = compteDeResultat(t, 'chalet')
  const obj = objectifBien(t, 'chalet')
  const attendus = revenusAttendus(t).filter((a) => a.statut === 'a_venir').slice(0, 2)
  const tr = tresorerie(t)
  const b = construireBase(t)
  const k = b ? lancer(b.base, preReglages(b)[0].p).k : null
  const K = (c: number) => `${Math.round(c / 100_000)}${' '}k$`
  return (
    <div className="b-tuiles">
      {(e.valeurNette.avoirs !== 0 || e.valeurNette.dettes !== 0 || vn) && (
        <Tuile href="/patrimoine/valeur-nette" titre="Valeur nette">
          {/* Le même chiffre que le sommaire et l'écran Valeur nette : celui de l'ensemble. */}
          <b className="b-num b-tuile-g">{montant(e.valeurNette.nette)}</b>
          {vn && <span className="note b-muted">{montant(vn.variation, { signe: true })} en 12 mois</span>}
        </Tuile>
      )}
      <Tuile href="/analyses/flux" titre="Entrées et sorties">
        <R g={`Entré moins sorti, ${e.mesure.duree}`} d={montant(e.total.flux, { signe: true })} />
        <R g="Sans compter le capital remboursé" d={montant(e.total.resultat, { signe: true })} />
      </Tuile>
      <Tuile href="/patrimoine/dettes" titre="Dettes">
        <b className="b-num b-tuile-g">{montant(ds.total)}</b>
        {ds.dettes.slice(0, 3).map((d) => <R key={d.compteId} g={d.nom} d={K(d.solde)} />)}
      </Tuile>
      {bu && bu.lignes.length > 0 && (
        <Tuile href="/analyses/budget" titre="Budgets">
          {bu.lignes.slice(0, 3).map((l) => {
            const { depense, enveloppe } = partBudget(l)
            const trop = depense > enveloppe
            return <R key={l.categorieId} g={l.nom} d={<span className={trop ? 'b-status is-problem' : undefined}>{trop && <Icone nom="alerte" titre="dépassé" />}{Math.round((depense / Math.max(1, enveloppe)) * 100)} %</span>} />
          })}
          <span className="note b-muted">du budget ({bu.lignes[0].libelle})</span>
        </Tuile>
      )}
      {k && (
        <Tuile href="/patrimoine/simulateur?question=retraite" titre="Retraite">
          <R g="Dette à la retraite" d={K(k.detteRetraite * 100)} />
          <R g="Revenus nets / mois" d={montant(Math.round(k.revRetraite) * 100)} />
          <span className="note b-muted">vos mesures, dollars d’aujourd’hui</span>
        </Tuile>
      )}
      {ch && (
        <Tuile href="/analyses/immeubles?bien=chalet" titre="Chalet">
          <R g={`Ce qu’il rapporte, ${ch.mesure.duree}`} d={montant(ch.resultat, { signe: true })} />
          {obj != null && <R g="Objectif" d={`${montant(obj)} / an`} />}
        </Tuile>
      )}
      {tr && (
        <Tuile href="/analyses/tresorerie" titre="Les trois prochains mois">
          <R g="Dû sur la marge, aujourd’hui" d={montant(Math.max(0, -tr.margeDepart))} />
          <R g={`Le ${dateCourte(tr.fin)}`} d={montant(Math.max(0, -tr.semaines.at(-1)!.marge))} />
        </Tuile>
      )}
      {attendus.length > 0 && (
        <Tuile href="/analyses/revenus" titre="Revenus attendus">
          {attendus.map((a) => <R key={a.cle} g={`${dateCourte(a.prochain)} · ${a.nom}`} d={montant(a.montant)} />)}
        </Tuile>
      )}
      <Tuile href="/patrimoine/simulateur" titre="Simulateur">
        <span className="note b-muted">Serons-nous sans dette à la retraite ? Retraite, rentes, chalet, renouvellement, études : un seul simulateur.</span>
      </Tuile>
    </div>
  )
}
