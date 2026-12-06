import Link from 'next/link'
import { Etiquette, Retour, Tete, Vide } from '@/components/ui'
import { PlusMoinsParMois } from '@/components/graphes'
import { Kpi, Kpis, moisLong, periodeTexte, Rangees, Section } from '@/components/analyse'
import { ensemble } from '@/lib/ensemble'
import { LIGNES_DU_PONT } from '@/lib/ledger/definitions'
import { montant } from '@/lib/format'
import { reponseFlux } from '@/lib/reponses'
import { bd } from '@/lib/db'

export const dynamic = 'force-dynamic'

export default function FluxEtResultat() {
  const e = ensemble()
  if (!e)
    return (
      <>
        <Retour href="/analyses" libelle="Analyses" />
        <Vide titre="Aucune opération encore" texte="Le flux se mesure dès que vos relevés sont lus." action={<Link className="b-btn b-btn--pri" href="/deposer">Déposer un relevé</Link>} />
      </>
    )
  const { total } = e
  const marges = e.variations.filter((v) => v.type === 'marge' && v.avant != null && v.apres != null)
  const hausseMarge = marges.reduce((x, v) => x + (v.avant! - v.apres!), 0)
  const tries = [...e.parMois].sort((a, b) => a.flux - b.flux)
  const pire = tries[0]
  const meilleur = tries[tries.length - 1]
  const sousZero = e.parMois.filter((m) => m.flux < 0).length
  return (
    <>
      <Retour href="/analyses" libelle="Analyses" />
      <Tete
        sur="Où va l’argent ?"
        titre={reponseFlux(bd())?.titre ?? 'Où va l’argent ?'}
        chiffre={<span className="chiffre b-num">{montant(total.flux, { signe: true })}</span>}
        contexte={`${periodeTexte(e.periode)}. Le flux, c’est ce qui entre dans vos comptes chèques, cartes et marge moins ce qui en sort, capital et épargne compris. Le résultat, revenus moins dépenses, vient en second.`}
      />
      <Kpis>
        <Kpi titre="Flux de trésorerie" valeur={montant(total.flux, { signe: true })} note="capital et épargne compris" ton={total.flux < 0 ? 'mauvais' : 'bon'} />
        <Kpi titre="Résultat" valeur={montant(total.resultat, { signe: true })} note="revenus − dépenses" ton={total.resultat < 0 ? 'mauvais' : 'bon'} />
        {marges.length > 0 && <Kpi titre={hausseMarge >= 0 ? 'Hausse des marges' : 'Baisse des marges'} valeur={montant(Math.abs(hausseMarge))} note="dette de plus, mesurée aux soldes" ton={hausseMarge > 0 ? 'mauvais' : 'bon'} />}
        <Kpi titre="Par mois" valeur={montant(Math.round(total.flux / 12), { signe: true })} note="flux moyen" />
      </Kpis>

      <div className="cote" style={{ marginBottom: 16 }}>
        <Section titre="Du revenu au flux" sous="Chaque ligne se vérifie : résultat plus les lignes du dessous égale le flux, au cent près.">
          <Rangees
            lignes={[
              { cle: 'rev', gauche: 'Revenus', droite: montant(total.revenus) },
              { cle: 'dep', gauche: <>Dépenses de consommation{e.interetsEstimes && <> <Etiquette type="estime" /></>}</>, droite: montant(-total.depenses) },
              { cle: 'res', gauche: <b>Résultat</b>, droite: <b>{montant(total.resultat, { signe: true })}</b> },
              ...e.pont.map((l) => ({ cle: l.cle, gauche: LIGNES_DU_PONT[l.cle], droite: montant(l.cents, { signe: true }) })),
            ]}
            total={total.flux}
            signe
            libelleTotal="Flux de trésorerie"
          />
          {e.pont.some((l) => l.cle === 'non-classe') && (
            <p className="note b-muted" style={{ marginBottom: 0 }}>
              Les mouvements pas encore classés se règlent dans <Link href="/classer">À classer</Link> : chacun devient revenu, dépense ou transfert.
            </p>
          )}
          <p className="note" style={{ marginBottom: 0 }}><Link href="/analyses/reconciliation">Voir la réconciliation avec les soldes</Link></p>
        </Section>
        <Section titre="Flux de chaque mois" sous={`${sousZero} mois sur 12 sous zéro. Le plus bas : ${moisLong(pire.mois)} (${montant(pire.flux, { signe: true })}) ; le plus haut : ${moisLong(meilleur.mois)} (${montant(meilleur.flux, { signe: true })}).`}>
          <PlusMoinsParMois donnees={e.parMois.map((m) => ({ mois: m.mois, cents: m.flux }))} libelle="Flux de chaque mois" positif="surplus" negatif={marges.length ? 'déficit payé par la marge' : 'déficit'} />
        </Section>
      </div>

      <Section titre="Chaque mois, en chiffres">
        <div className="tw">
          <table className="note" style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr><th style={{ textAlign: 'left' }}>Mois</th><th style={{ textAlign: 'right' }}>Revenus</th><th style={{ textAlign: 'right' }}>Dépenses</th><th style={{ textAlign: 'right' }}>Résultat</th><th style={{ textAlign: 'right' }}>Flux</th></tr>
            </thead>
            <tbody>
              {e.parMois.map((m) => (
                <tr key={m.mois}>
                  <td><Link href={`/transactions?mois=${m.mois}`}>{moisLong(m.mois)}</Link></td>
                  <td className="b-num" style={{ textAlign: 'right' }}>{montant(m.revenus)}</td>
                  <td className="b-num" style={{ textAlign: 'right' }}>{montant(m.depenses)}</td>
                  <td className="b-num" style={{ textAlign: 'right' }}>{montant(m.resultat, { signe: true })}</td>
                  <td className="b-num" style={{ textAlign: 'right' }}>{montant(m.flux, { signe: true })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </>
  )
}
