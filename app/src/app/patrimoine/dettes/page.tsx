import Link from 'next/link'
import { Etiquette, Retour, Tete, Vide } from '@/components/ui'
import { Courbe } from '@/components/graphes'
import { Kpi, Kpis, Rangees, Section } from '@/components/analyse'
import { dettes } from '@/lib/analyses'
import { lienOperations, NOM_TYPE } from '@/lib/ensemble'
import { dateCourte, montant } from '@/lib/format'
import { reponseDettes } from '@/lib/reponses'
import { bd } from '@/lib/db'

export const dynamic = 'force-dynamic'

const virgule = (n: number) => String(n).replace('.', ',')

export default function Dettes() {
  const d = dettes()
  if (!d.dettes.length)
    return (
      <>
        <Retour href="/patrimoine" libelle="Patrimoine" />
        <Vide titre="Aucune dette connue" texte="Les dettes apparaissent avec le premier solde de chaque prêt, marge ou carte." action={<Link className="b-btn b-btn--pri" href="/reglages/comptes">Réglages › Comptes</Link>} />
      </>
    )
  const p = d.prochainRenouvellement
  return (
    <>
      <Retour href="/patrimoine" libelle="Patrimoine" />
      <Tete sur="Quelle dette rembourser en premier ?" titre={reponseDettes(bd())?.titre ?? 'Quelle dette rembourser en premier ?'} chiffre={<span className="chiffre b-num">{montant(d.total)}</span>} contexte="De la plus chère à la moins chère, au dernier solde connu de chacune." />
      <Kpis>
        <Kpi titre="Total" valeur={montant(d.total)} note={`${d.dettes.length} dette${d.dettes.length > 1 ? 's' : ''}`} ton="mauvais" />
        <Kpi titre="Intérêts par an" valeur={`≈ ${montant(d.interetsAn)}`} note="soldes × taux actuels" />
        <Kpi titre="Intérêts payés, 12 mois" valeur={<Link href={lienOperations({ nature: 'interets', du: d.periode?.debut, au: d.periode?.fin })}>{montant(d.interets12Mois)}</Link>} note={d.interetsEstimes ? <Etiquette type="estime" /> : 'mesurés'} />
        <Kpi titre="Paiements fixes" valeur={`${montant(d.paiementsParMois)}/mois`} note="capital et intérêts" />
        {p && <Kpi titre="Prochain renouvellement" valeur={dateCourte(p.finTerme!)} note={`${p.nom}, ${montant(p.solde)}`} />}
      </Kpis>
      <Section titre="Chaque dette">
        <Rangees
          lignes={d.dettes.map((x) => ({
            cle: x.compteId,
            gauche: (
              <>
                <Link href={lienOperations({ compte: x.compteId })}>{x.nom}{x.derniers4 ? ` ··${x.derniers4}` : ''}</Link>
                <span className="note b-muted" style={{ display: 'block' }}>
                  {NOM_TYPE[x.type]}
                  {x.taux != null ? ` · ${virgule(x.taux)} %${x.typeTaux ? ` ${x.typeTaux}` : ''}` : x.type === 'carte' ? ' · solde du relevé, payé à l’échéance' : ' · taux inconnu'}
                  {x.paiementParMois ? ` · ${montant(x.paiementParMois)}/mois` : ''}
                  {x.finTerme ? ` · terme jusqu’au ${dateCourte(x.finTerme)}` : ''}
                  {x.limite ? ` · limite ${montant(x.limite)}` : ''}
                  {` · au ${dateCourte(x.soldeLe)}`}
                </span>
              </>
            ),
            droite: montant(x.solde),
          }))}
          total={d.total}
          libelleTotal="Total"
        />
        {d.dettes.some((x) => x.taux == null && x.type !== 'carte') && (
          <p className="note b-muted" style={{ marginBottom: 0 }}>Une dette sans taux ne peut pas être classée : <Link href="/reglages/comptes">entrez son taux</Link>.</p>
        )}
      </Section>
      <div className="cote" style={{ marginBottom: 16 }}>
        {d.marges.map((m) => (
          <Section key={m.compteId} titre={m.parMois != null && m.parMois > 0 ? `${m.nom} : + ${montant(m.parMois)} de dette par mois` : m.nom} sous="Dette à la fin de chaque mois, mesurée aux soldes des relevés.">
            <Courbe points={m.points.map((x) => ({ date: x.date, cents: x.cents == null ? null : -x.cents }))} libelle={`Dette de ${m.nom} à la fin de chaque mois`} />
          </Section>
        ))}
        <Section titre="Recommandations à règles" sous="Seulement des règles écrites : un taux au-dessus de 8 % remboursable par une source sous 5 %, un renouvellement dans les 60 jours.">
          {d.recommandations.length ? (
            <Rangees lignes={d.recommandations.map((r, i) => ({ cle: String(i), gauche: <>{r.titre}<span className="note b-muted" style={{ display: 'block' }}>{r.detail}</span></>, droite: r.economieAn ? <span className="b-chip b-chip--good" style={{ whiteSpace: 'nowrap' }}>≈ {montant(r.economieAn)}/an</span> : '' }))} />
          ) : (
            <p className="note b-muted" style={{ margin: 0 }}>Aucune règle ne se déclenche avec les taux entrés.</p>
          )}
        </Section>
      </div>
    </>
  )
}
