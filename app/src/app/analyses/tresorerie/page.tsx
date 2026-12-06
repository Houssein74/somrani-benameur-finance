// Trésorerie 90 jours : ce qui est prévu, semaine par semaine, et le solde de la marge qui en suit.
import Link from 'next/link'
import { Retour, Tete, Vide } from '@/components/ui'
import { Courbes } from '@/components/graphes'
import { Kpi, Kpis, Section } from '@/components/analyse'
import { bd } from '@/lib/db'
import { dateCourte, montant } from '@/lib/format'
import { tresorerie, type Source } from '@/lib/tresorerie'
import { reponseTresorerie } from '@/lib/reponses'

export const dynamic = 'force-dynamic'
const SOURCE: Record<Source, string> = { revenu: 'série de revenus', abonnement: 'abonnement', pret: 'paiement de prêt', frais: 'frais annuel', boni: 'boni', rythme: 'rythme' }

export default function Tresorerie() {
  const t = tresorerie(bd())
  if (!t)
    return (
      <>
        <Retour href="/analyses" libelle="Analyses" />
        <Vide titre="Aucune opération encore" texte="La prévision part de vos relevés." action={<Link className="b-btn b-btn--pri" href="/deposer">Déposer un relevé</Link>} />
      </>
    )
  const du = (cents: number) => montant(Math.max(0, -cents))
  const fin = t.semaines.at(-1)!
  return (
    <>
      <Retour href="/analyses" libelle="Analyses" />
      <Tete
        sur="La marge va-t-elle tenir ?"
        titre={reponseTresorerie(bd())?.titre ?? 'La marge va-t-elle tenir ?'}
        chiffre={<span className="chiffre b-num">{du(fin.marge)}</span>}
        contexte={`Dû sur la marge prévu le ${dateCourte(t.fin)}, du ${dateCourte(t.depart)} (dernière opération connue) : revenus qui reviennent, abonnements, paiements de prêts, frais annuels payés il y a un an, boni, plus le rythme habituel des dépenses (${montant(t.rythme)} par semaine).`}
      />
      <Kpis>
        <Kpi titre="Marge aujourd’hui" valeur={du(t.margeDepart)} note={t.margeDepartDate ? `relevé du ${dateCourte(t.margeDepartDate)}` : 'aucun solde connu'} />
        <Kpi titre="Point le plus haut dû" valeur={t.pointBas ? du(t.pointBas.marge) : '—'} note={t.pointBas ? `semaine du ${dateCourte(t.pointBas.debut)}` : undefined} ton="mauvais" />
        <Kpi titre="Dans 90 jours" valeur={du(fin.marge)} note={fin.marge < t.margeDepart ? `+${montant(t.margeDepart - fin.marge)} de dette` : `−${montant(fin.marge - t.margeDepart)} de dette`} ton={fin.marge < t.margeDepart ? 'mauvais' : 'bon'} />
      </Kpis>
      <Section titre="Dû sur la marge, semaine par semaine">
        <Courbes etiquettes={t.semaines.map((w) => dateCourte(w.debut).replace(/ \d{4}$/, ''))} series={[{ nom: 'Dû sur la marge', couleur: 'var(--data)', valeurs: t.semaines.map((w) => Math.max(0, -w.marge)) }]} libelle="Dû sur la marge prévu chaque semaine" />
      </Section>
      <Section titre="Ce qui est prévu" sous="Chaque ligne dit sa source. Les montants d’une série sont la médiane de ses trois derniers.">
        <div className="b-table">
          <table>
            <thead><tr><th>Date</th><th>Quoi</th><th>Source</th><th className="n">Montant</th></tr></thead>
            <tbody>
              {t.prevus.map((p, i) => (
                <tr key={i}>
                  <td>{dateCourte(p.date)}</td>
                  <td style={{ whiteSpace: 'normal' }}>{p.nom}</td>
                  <td className="note b-muted">{SOURCE[p.source]}{p.note ? ` · ${p.note}` : ''}</td>
                  <td className="n" style={{ color: p.cents > 0 ? 'var(--good)' : undefined }}>{montant(p.cents, { signe: true })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="note b-muted">Ni les factures reçues ni les rappels d’échéances (taxes, assurances) ne sont encore lus : ils viendront avec les documents. Une série de revenus marquée interrompue n’est pas prévue.</p>
      </Section>
    </>
  )
}
