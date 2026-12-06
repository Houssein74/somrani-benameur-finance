// Les trois prochains mois : ce qui est prévu, semaine par semaine, et le solde de la marge qui en suit. La prévision
// part d'aujourd'hui ; les jours entre le dernier solde connu et aujourd'hui sont estimés et le disent.
import Link from 'next/link'
import { DouVient, Etiquette, Retour, Tete, Vide } from '@/components/ui'
import { Courbes } from '@/components/graphes'
import { Kpi, Kpis, Section } from '@/components/analyse'
import { bd } from '@/lib/db'
import { dateCourte, montant, nomMoisAnnee } from '@/lib/format'
import { soldeMarge, tresorerie, type Prevu, type Source } from '@/lib/tresorerie'
import { reponseTresorerie } from '@/lib/reponses'

export const dynamic = 'force-dynamic'
const SOURCE: Record<Source, string> = {
  revenu: 'revenu qui revient',
  abonnement: 'abonnement',
  pret: 'paiement de prêt',
  frais: 'frais annuel',
  facture: 'facture',
  taxes: 'taxes',
  assurance: 'assurance',
  interets: 'intérêts',
  boni: 'boni',
  rythme: 'rythme',
}
const sansAnnee = (d: string) => dateCourte(d).replace(/ \d{4}$/, '')

export default function Tresorerie() {
  const t = tresorerie(bd())
  if (!t || !t.semaines.length)
    return (
      <>
        <Retour href="/analyses" libelle="Analyses" />
        <Vide titre="Aucune opération encore" texte="La prévision part de vos relevés." action={<Link className="b-btn b-btn--pri" href="/deposer">Déposer un relevé</Link>} />
      </>
    )
  const fin = t.semaines.at(-1)!
  const libre = t.semaines.some((w) => w.marge >= 0)
  const pointBas = t.pointBas
  const variation = fin.marge - t.margeDepart
  // Les éléments prévus, groupés par mois (les jours estimés avec leur mois).
  const mois = [...t.prevus.reduce((m, p) => m.set(p.date.slice(0, 7), [...(m.get(p.date.slice(0, 7)) ?? []), p]), new Map<string, Prevu[]>())]
  return (
    <>
      <Retour href="/analyses" libelle="Analyses" />
      <Tete
        sur="Les trois prochains mois"
        titre={reponseTresorerie(bd())?.titre ?? 'La marge va-t-elle tenir ?'}
        chiffre={<span className="chiffre b-num">{soldeMarge(fin.marge)}</span>}
        contexte={
          <>
            Sur la marge le {dateCourte(t.fin)}, à partir d’aujourd’hui. <b>Relevés jusqu’au {dateCourte(t.relevesJusquau)}</b>.
          </>
        }
      />
      {t.estime && (
        <p className="c3-estime note">
          <Etiquette type="estime" />
          <span>
            Du {dateCourte(t.estime.du)} au {dateCourte(t.estime.au)}, rien n’est encore relevé : ces {t.estime.jours} jours sont estimés ({montant(t.estime.net, { signe: true })}). Le dernier solde connu de la marge date du {dateCourte(t.margeDepartDate ?? t.relevesJusquau)}.
          </span>
        </p>
      )}
      <Kpis>
        <Kpi titre={t.estime ? 'Marge ce matin (estimé)' : 'Marge ce matin'} valeur={soldeMarge(t.margeDepart)} note={t.margeDepartDate ? `connu le ${dateCourte(t.margeDepartDate)} : ${soldeMarge(t.margeConnue)}` : 'aucun solde connu'} />
        {pointBas && (
          <Kpi
            titre={pointBas.marge < 0 ? 'Le plus haut dû' : 'Le plus bas disponible'}
            valeur={soldeMarge(pointBas.marge)}
            note={`semaine du ${sansAnnee(pointBas.debut)}`}
            ton={pointBas.marge < 0 && pointBas.marge < t.margeDepart ? 'mauvais' : undefined}
          />
        )}
        <Kpi
          titre="Dans trois mois"
          valeur={soldeMarge(fin.marge)}
          note={variation < 0 ? `+${montant(-variation)} de dette` : `−${montant(variation)} de dette`}
          ton={variation < 0 ? 'mauvais' : 'bon'}
        />
      </Kpis>
      <Section titre={libre ? 'La marge, semaine par semaine' : 'Dû sur la marge, semaine par semaine'} sous="Chaque point est le solde prévu à la fin de la semaine.">
        <Courbes
          etiquettes={t.semaines.map((w) => sansAnnee(w.debut))}
          series={[
            { nom: 'Dû sur la marge', couleur: 'var(--data)', valeurs: t.semaines.map((w) => Math.max(0, -w.marge)) },
            ...(libre ? [{ nom: 'Disponible', couleur: 'var(--good)', valeurs: t.semaines.map((w) => Math.max(0, w.marge)) }] : []),
          ]}
          libelle="Solde de la marge prévu chaque semaine"
        />
        <DouVient titre="Comment c’est calculé">
          <p className="note">
            Tout ce qui entre et sort passe par la marge, qui absorbe le reste. Aux éléments prévus ci-dessous s’ajoutent les dépenses de tous les jours, au rythme de <b>{montant(t.rythme)} par semaine</b> : la moyenne de {t.semainesRythme} semaine{t.semainesRythme > 1 ? 's' : ''} complète{t.semainesRythme > 1 ? 's' : ''} de relevés jusqu’au {dateCourte(t.relevesJusquau)}, grosses dépenses comprises, sans les abonnements, ni les factures, taxes et frais prévus à part.
          </p>
          <p className="note">
            {t.interets
              ? `Intérêts de la marge : ${String(Math.round(t.interets.taux * 100) / 100).replace('.', ',')} % par an sur le solde prévu, prélevés ${t.interets.jour}${t.interets.suppose ? ' (jour supposé)' : ''}.`
              : 'Le taux de la marge n’est pas connu : ses intérêts ne sont pas comptés. Ajoutez-le dans Réglages › Comptes.'}
          </p>
        </DouVient>
      </Section>
      <Section titre="Ce qui est prévu" sous="Par mois : ce qui entre, puis ce qui sort, hors dépenses de tous les jours. Chaque ligne dit d’où elle vient ; un revenu qui revient prend la médiane de ses trois derniers montants.">
        {mois.map(([m, lignes], k) => {
          const entrees = lignes.filter((p) => p.cents > 0).reduce((x, p) => x + p.cents, 0)
          const sorties = lignes.filter((p) => p.cents < 0).reduce((x, p) => x - p.cents, 0)
          return (
            <details key={m} className="c3-mois" open={k === 0}>
              <summary>
                <span className="c3-mois-nom">{nomMoisAnnee(m)}</span>
                <span className="note b-muted">
                  {lignes.length} élément{lignes.length > 1 ? 's' : ''} · {montant(entrees, { signe: true })} · {montant(-sorties, { signe: true })}
                </span>
              </summary>
              <ul className="c3-prevus">
                {lignes.map((p, i) => (
                  <li key={i} className={p.estime ? 'is-estime' : undefined}>
                    <span className="c3-quoi">
                      <span className="c3-nom">{p.nom}</span>
                      <span className="note b-muted">
                        {sansAnnee(p.date)} · {SOURCE[p.source]}
                        {p.note ? ` · ${p.note}` : ''}
                        {p.estime ? ' · estimé' : ''}
                      </span>
                    </span>
                    <span className={`b-num c3-montant${p.cents > 0 ? ' is-entree' : ''}`}>{montant(p.cents, { signe: true })}</span>
                  </li>
                ))}
              </ul>
            </details>
          )
        })}
        <p className="note b-muted">Les factures, comptes de taxes et polices d’assurance déposés sont lus ; une série de revenus marquée interrompue n’est pas prévue.</p>
      </Section>
    </>
  )
}
