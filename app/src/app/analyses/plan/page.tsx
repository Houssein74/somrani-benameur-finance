// Plan de redressement : une seule base, la projection du simulateur pour la première année pleine, sans puis avec vos
// mesures ; le flux mesuré n'y sert qu'à expliquer l'écart. Et l'ordre où rembourser les dettes.
import Link from 'next/link'
import { Retour, Tete, Vide } from '@/components/ui'
import { Barres, Kpi, Kpis, Rangees, Section } from '@/components/analyse'
import { bd } from '@/lib/db'
import { montant } from '@/lib/format'
import { ensemble } from '@/lib/ensemble'
import { abonnements } from '@/lib/abonnements'
import { construireBase } from '@/lib/simulateur/base'
import { lancer } from '@/lib/simulateur/moteur'
import { preReglages } from '@/lib/simulateur/scenarios'
import { reponsePlan } from '@/lib/reponses'

export const dynamic = 'force-dynamic'
const c = (dollars: number) => Math.round(dollars * 100)

export default function Plan() {
  const b = construireBase(bd())
  const e = ensemble(bd())
  if (!b || !e)
    return (
      <>
        <Retour href="/analyses" libelle="Analyses" />
        <Vide titre="Aucune opération encore" texte="Le plan part de vos 12 derniers mois de relevés." action={<Link className="b-btn b-btn--pri" href="/deposer">Déposer un relevé</Link>} />
      </>
    )
  const [mesures, rien] = preReglages(b)
  const sans = lancer(b.base, rien.p).k
  const avec = lancer(b.base, mesures.p).k
  const an = sans.anPlein
  const effet = avec.budgetAn1 - sans.budgetAn1
  const reste = Math.max(0, -avec.budgetAn1)
  // Ce que rapporte chaque mesure : l'écart entre ce qui a été mesuré et votre cible, par mois.
  const parMesure = b.base.depenses
    .map((d) => ({ cle: d.id, nom: d.label, cents: c((d.base - (mesures.p.cibles[d.id] ?? d.base)) / 12), note: d.note }))
    .filter((x) => x.cents > 0)
    .sort((x, y) => y.cents - x.cents)
  if (mesures.p.autresEco > 0) parMesure.push({ cle: 'autres', nom: 'Autres économies', cents: c(mesures.p.autresEco), note: undefined })
  const annules = abonnements(bd()).filter((a) => a.statut === 'annule' && !a.revient).reduce((x, a) => x + a.parMoisCents, 0)
  const fluxMois = Math.round(e.total.flux / 12)
  // L'ordre de remboursement : la dette la plus chère d'abord ; une dette moins chère que la marge se paie à son rythme.
  const tauxMarge = mesures.p.tauxMarge
  const ordre = b.dettes.filter((d) => d.role !== 'ignorer' && d.taux != null).sort((x, y) => (y.taux ?? 0) - (x.taux ?? 0))
  return (
    <>
      <Retour href="/analyses" libelle="Analyses" />
      <Tete
        sur="Le plan avance-t-il ?"
        titre={reponsePlan(bd())?.titre ?? 'Le plan avance-t-il ?'}
        chiffre={<span className="chiffre b-num">{montant(c(avec.budgetAn1), { signe: true })}<span className="note"> / mois en {an}</span></span>}
        contexte={`Une seule base : la projection ${an} du simulateur, sans puis avec vos mesures (vos budgets). Cible : un flux à 0 $ par mois, une marge qui arrête de monter.`}
      />
      <Kpis>
        <Kpi titre={`${an} sans mesures`} valeur={`${montant(c(sans.budgetAn1), { signe: true })}/mois`} note="projection du simulateur" ton={sans.budgetAn1 < 0 ? 'mauvais' : 'bon'} />
        <Kpi titre="Vos mesures" valeur={`${montant(c(effet), { signe: true })}/mois`} note={effet >= 0 ? 'si elles tiennent' : 'vos budgets dépassent ce qui a été dépensé'} ton={effet > 0 ? 'bon' : effet < 0 ? 'mauvais' : undefined} />
        <Kpi titre={`${an} avec mesures`} valeur={`${montant(c(avec.budgetAn1), { signe: true })}/mois`} note={avec.budgetAn1 < 0 ? 'déficit restant' : 'surplus'} ton={avec.budgetAn1 < 0 ? 'mauvais' : 'bon'} />
        <Kpi titre="Reste à trouver" valeur={reste ? `${montant(c(reste))}/mois` : 'cible atteinte'} note={reste ? 'dans le simulateur : « Autres économies »' : 'flux à 0 $ ou mieux'} ton={reste ? 'mauvais' : 'bon'} />
      </Kpis>
      <div className="cote" style={{ marginBottom: 16 }}>
        <Section titre="Ce que rapportent vos mesures, par mois" sous="L’écart entre les 12 derniers mois et votre budget, catégorie par catégorie. Les budgets se changent dans Analyses › Budget.">
          {parMesure.length ? <Barres lignes={parMesure} /> : <p className="note b-muted" style={{ margin: 0 }}>Aucune mesure encore : fixez des budgets sous les 12 derniers mois dans <Link href="/analyses/budget">Budget</Link>.</p>}
          {annules > 0 && <p className="note b-muted">Abonnements annulés : {montant(annules)} par mois de plus, pas encore comptés dans la projection (ils restent dans les 12 derniers mois mesurés).</p>}
        </Section>
        <Section titre="Pourquoi pas le flux mesuré ?" sous="Le flux des 12 derniers mois est le passé ; la projection applique le présent (paiements au plein montant, revenus qui reviennent, allocations qui finissent, intérêts sur le solde actuel).">
          <Rangees
            lignes={[
              { cle: 'f', gauche: 'Flux mesuré, par mois (12 mois)', droite: montant(fluxMois, { signe: true }) },
              { cle: 'e', gauche: `Ce qui change en ${an} (revenus isolés, paiements, allocations, intérêts…)`, droite: montant(c(sans.budgetAn1) - fluxMois, { signe: true }) },
            ]}
            total={c(sans.budgetAn1)}
            signe
            libelleTotal={`Projection ${an} sans mesures`}
          />
          <p className="note b-muted">Le détail se lit dans le <Link href="/patrimoine/simulateur">simulateur</Link>, année par année.</p>
        </Section>
      </div>
      <Section titre="Dans quel ordre rembourser" sous={`Un surplus va d’abord à la dette la plus chère. Une dette moins chère que la marge (${String(tauxMarge).replace('.', ',')} %) se paie à son rythme : la rembourser plus vite avec la marge coûterait plus. Pour rembourser une dette liée à un bien loué, empruntez dans un sous-compte à part : ses intérêts restent déductibles.`}>
        <Rangees
          lignes={ordre.map((d, i) => ({
            cle: d.compteId,
            gauche: <>{i + 1}. {d.nom}<span className="note b-muted"> · {String(d.taux).replace('.', ',')} %{d.bienId ? ' · liée à un bien' : ''}{(d.taux ?? 0) < tauxMarge && d.role !== 'marge' ? ' · à son rythme' : ''}</span></>,
            droite: montant(d.solde),
          }))}
        />
      </Section>
      <Section titre="Suivi mensuel contre la cible">
        <p className="corps" style={{ margin: 0 }}>Chaque mois clos, le flux réel sera comparé à la projection « avec mesures » du même mois ; un mois sous la projection deviendra un élément d’Aujourd’hui.</p>
      </Section>
    </>
  )
}
