import Link from 'next/link'
import { Retour, Tete, Vide } from '@/components/ui'
import { Courbe } from '@/components/graphes'
import { Kpi, Kpis, Rangees, Section } from '@/components/analyse'
import { historiqueValeurNette } from '@/lib/analyses'
import { ensemble, lienOperations, NOM_TYPE } from '@/lib/ensemble'
import { dateCourte, montant } from '@/lib/format'
import { reponseValeurNette } from '@/lib/reponses'
import { bd } from '@/lib/db'

export const dynamic = 'force-dynamic'

export default function ValeurNette() {
  const e = ensemble()
  const h = historiqueValeurNette()
  if (!e || !h)
    return (
      <>
        <Retour href="/patrimoine" libelle="Patrimoine" />
        <Vide titre="Aucun solde encore" texte="La valeur nette se calcule dès que vos relevés sont lus." action={<Link className="b-btn b-btn--pri" href="/deposer">Déposer un relevé</Link>} />
      </>
    )
  const v = e.valeurNette
  const actifs = v.avoirs + v.immobilier
  const partImmo = actifs ? Math.round((v.immobilier / actifs) * 100) : 0
  return (
    <>
      <Retour href="/patrimoine" libelle="Patrimoine" />
      <Tete
        sur="Combien vaut notre patrimoine ?"
        titre={reponseValeurNette(bd())?.titre ?? 'Combien vaut notre patrimoine ?'}
        chiffre={<span className="chiffre b-num">{montant(v.nette)}</span>}
        contexte="Soldes au dernier relevé de chaque compte, immobilier à la dernière valeur entrée. Chaque montant est daté."
      />
      <Kpis>
        <Kpi titre="Actifs" valeur={montant(actifs)} note={`immobilier ${partImmo} %`} />
        <Kpi titre="Dettes" valeur={montant(v.dettes)} note={`${e.dettes.length} dette${e.dettes.length > 1 ? 's' : ''}`} ton="mauvais" />
        <Kpi titre="Valeur nette" valeur={montant(v.nette)} />
        <Kpi titre="En 12 mois" valeur={montant(h.variation, { signe: true })} note={<Link href="/analyses/reconciliation">voir la vérification</Link>} ton={h.variation < 0 ? 'mauvais' : 'bon'} />
      </Kpis>
      <div className="cote" style={{ marginBottom: 16 }}>
        <Section titre="Ce que vous possédez et ce que vous devez">
          <Rangees
            lignes={[
              ...e.biens.map((b) => ({ cle: `b-${b.id}`, gauche: <>{b.nom}<span className="note b-muted" style={{ display: 'block' }}>{b.source === 'evaluation' ? 'Évaluation' : b.source === 'role_municipal' ? 'Rôle municipal' : 'Votre estimation'} du {dateCourte(b.date)}</span></>, droite: montant(b.cents) })),
              ...e.avoirs.map((a) => ({ cle: a.compteId, gauche: <><Link href={lienOperations({ compte: a.compteId })}>{a.nom}</Link><span className="note b-muted" style={{ display: 'block' }}>{NOM_TYPE[a.type]} · au {dateCourte(a.date)}</span></>, droite: montant(a.cents) })),
              ...e.dettes.map((d) => ({ cle: d.compteId, gauche: <><Link href={lienOperations({ compte: d.compteId })}>{d.nom}</Link><span className="note b-muted" style={{ display: 'block' }}>{NOM_TYPE[d.type]} · au {dateCourte(d.date)}</span></>, droite: montant(d.cents) })),
            ]}
            total={v.nette}
            libelleTotal="Valeur nette"
          />
          <p className="note" style={{ marginBottom: 0 }}><Link href="/reglages/comptes">Mettre à jour une évaluation</Link> (Réglages › Comptes › Biens)</p>
        </Section>
        <Section titre="Historique" sous="Reconstituée à la fin de chaque mois à partir des soldes des relevés, ajustés des opérations entre deux relevés ; l’immobilier à la dernière valeur connue à cette date.">
          <Courbe points={h.points.map((p) => ({ date: p.date, cents: p.nette }))} libelle="Valeur nette à la fin de chaque mois" />
          {h.reconstitue && <p className="note b-muted" style={{ marginBottom: 0 }}>Certains comptes n’ont pas de relevé au début de la période : leur premier solde connu est reporté en arrière, sans rendement.</p>}
        </Section>
      </div>
    </>
  )
}
