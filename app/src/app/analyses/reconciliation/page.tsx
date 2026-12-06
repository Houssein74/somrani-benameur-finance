import Link from 'next/link'
import { Icone, Retour, Tete, Vide } from '@/components/ui'
import { FiabiliteMesure, periodeTexte, Rangees, Section } from '@/components/analyse'
import { Comparatif } from '@/components/ui'
import { reconciliation, SEUIL_VERIFICATION } from '@/lib/analyses'
import { NOM_TYPE } from '@/lib/ensemble'
import { dateCourte, montant } from '@/lib/format'
import { reponseReconciliation } from '@/lib/reponses'
import { bd } from '@/lib/db'

export const dynamic = 'force-dynamic'

const Verdict = ({ tient }: { tient: boolean | null }) =>
  tient == null ? (
    <span className="b-chip b-chip--watch">solde manquant</span>
  ) : tient ? (
    <span className="b-chip b-chip--good"><Icone nom="check" /> confirmé</span>
  ) : (
    <span className="b-chip b-chip--bad"><Icone nom="alerte" /> à expliquer</span>
  )

export default function Reconciliation() {
  const r = reconciliation()
  if (!r)
    return (
      <>
        <Retour href="/analyses" libelle="Analyses" />
        <Vide titre="Aucune opération encore" texte="La réconciliation se fait dès que vos relevés sont lus." action={<Link className="b-btn b-btn--pri" href="/deposer">Déposer un relevé</Link>} />
      </>
    )
  const { vn, verification: v } = r
  const termesInconnus = r.termes.filter((x) => x.cents == null)
  const seuilTexte = `${montant(v.seuil)} : le plus grand de ${montant(SEUIL_VERIFICATION.minimumCents)} et de ${String(SEUIL_VERIFICATION.partDesSorties * 100).replace('.', ',')} % de ce qui est sorti en ${r.mesure.duree} (${montant(v.sorties)} de dépenses, capital et épargne)`
  const sansSolde = [...new Set([...vn.avant.sansSolde, ...vn.apres.sansSolde])]
  const signe = (type: string) => (type === 'cheques' ? '' : '− ')
  return (
    <>
      <Retour href="/analyses" libelle="Analyses" />
      <Tete
        sur="Les chiffres se tiennent-ils ?"
        titre={reponseReconciliation(bd())?.titre ?? 'Les chiffres se tiennent-ils ?'}
        contexte={`${periodeTexte(r.periode)}. Deux vérifications : ce qui est entré moins ce qui est sorti doit se retrouver dans les soldes de vos relevés, et la valeur nette doit bouger des revenus moins les dépenses, du rendement des placements et des réévaluations. Ce qui reste est l’écart inexpliqué, toujours montré.`}
      />
      <FiabiliteMesure m={r.mesure} />
      <Section titre="Les deux vérifications" sous={`Chacune est confirmée si son écart reste sous ${seuilTexte}.`}>
        <Comparatif
          colonnes={['Écart inexpliqué', 'Verdict']}
          lignes={[
            { libelle: 'Entré moins sorti, retrouvé dans les soldes des comptes', valeurs: [v.flux.ecart == null ? 'inconnu' : montant(v.flux.ecart, { signe: true }), <Verdict key="f" tient={v.flux.tient} />] },
            { libelle: 'Valeur nette, retrouvée dans les revenus, le rendement et les réévaluations', valeurs: [montant(v.vn.ecart, { signe: true }), <Verdict key="v" tient={v.vn.tient} />] },
          ]}
        />
      </Section>
      {(termesInconnus.length > 0 || sansSolde.length > 0) && (
        <div className="b-card" style={{ marginBottom: 16, borderLeft: '3px solid var(--watch)' }}>
          <p className="corps" style={{ margin: 0 }}>
            <b>Provisoire.</b> {termesInconnus.length > 0 ? `${termesInconnus.length} terme(s) du flux sans solde au début ou à la fin : l’écart est inconnu, pas petit. ` : ''}
            {sansSolde.length > 0 ? `Sans aucun solde : ${sansSolde.join(', ')}.` : ''} <Link href="/deposer">Voir ce qui manque</Link>
          </p>
        </div>
      )}
      <div className="cote" style={{ marginBottom: 16 }}>
        <Section titre="Entré moins sorti, compte par compte" sous={`Entré moins sorti = variation des comptes chèques − variation des marges − variation des soldes dus des cartes. Soldes du ${dateCourte(r.periode.veille)} et du ${dateCourte(r.periode.a)}, aux dates exactes.`}>
          <Rangees
            lignes={[
              { cle: 'flux', gauche: `Entré moins sorti, ${r.mesure.duree} (mesuré)`, droite: montant(r.flux, { signe: true }) },
              ...r.termes.map((x) => ({
                cle: x.type,
                gauche: (
                  <>
                    {signe(x.type)}{NOM_TYPE[x.type]}
                    <span className="note b-muted" style={{ display: 'block' }}>
                      {x.comptes.length
                        ? x.comptes.map((v) => `${v.nom} : ${v.avant != null ? montant(v.avant) : '?'} → ${v.apres != null ? montant(v.apres) : '?'}`).join(' · ')
                        : 'aucun compte'}
                    </span>
                  </>
                ),
                droite: x.cents == null ? <span className="b-chip b-chip--watch">solde manquant</span> : montant(x.cents, { signe: true }),
              })),
            ]}
            total={r.ecartFlux == null ? 'inconnu' : r.ecartFlux}
            signe
            libelleTotal="Écart inexpliqué"
          />
          <p className="note b-muted" style={{ marginBottom: 0 }}>
            Une marge ou une carte est un solde négatif : sa variation se lit déjà avec le signe. Un écart vient d’un relevé manquant, d’une opération inscrite un autre jour que l’achat, ou d’un solde mal lu.
          </p>
        </Section>
        <Section titre="La valeur nette" sous="Variation de la valeur nette = revenus moins dépenses + rendement des placements + réévaluations ; le reste est l’écart inexpliqué.">
          <Rangees
            lignes={[
              { cle: 'avant', gauche: `Valeur nette au ${dateCourte(vn.avant.date)}`, droite: montant(vn.avant.nette) },
              { cle: 'res', gauche: '+ Revenus moins dépenses', droite: montant(vn.resultat, { signe: true }) },
              { cle: 'rend', gauche: <>+ Rendement des placements<span className="note b-muted" style={{ display: 'block' }}>variation des placements moins {montant(vn.apports)} versés depuis vos comptes</span></>, droite: montant(vn.rendement, { signe: true }) },
              { cle: 'reev', gauche: '+ Réévaluation immobilière', droite: montant(vn.reevaluation, { signe: true }) },
              { cle: 'att', gauche: <b>= Valeur nette attendue</b>, droite: <b>{montant(vn.attendue)}</b> },
              { cle: 'mes', gauche: `Valeur nette mesurée au ${dateCourte(vn.apres.date)}`, droite: montant(vn.apres.nette) },
            ]}
            total={vn.ecart}
            signe
            libelleTotal="Écart inexpliqué"
          />
          {!v.vn.tient ? (
            <p className="note msg-probleme">
              <Icone nom="alerte" />
              Au-delà de {montant(v.seuil)} : causes probables, dans l’ordre : un relevé manquant, un virement vers un prêt ou un placement pas encore classé, un mouvement <Link href="/classer">à classer</Link>, une évaluation non saisie.
            </p>
          ) : (
            <p className="note b-muted" style={{ marginBottom: 0 }}>Sous le seuil de {montant(v.seuil)} : la valeur nette est confirmée.</p>
          )}
          {(vn.avant.immobilierEstime || vn.apres.immobilierEstime) && (
            <p className="note b-muted" style={{ marginBottom: 0 }}>Un bien n’a pas d’évaluation avant le début de la période : sa première valeur connue est utilisée.</p>
          )}
        </Section>
      </div>
      <Section titre="La valeur nette, poste par poste">
        <Rangees
          lignes={[
            { cle: 'c', gauche: 'Comptes chèques', droite: `${montant(vn.avant.comptes)} → ${montant(vn.apres.comptes)}` },
            { cle: 'p', gauche: 'Placements', droite: `${montant(vn.avant.placements)} → ${montant(vn.apres.placements)}` },
            { cle: 'i', gauche: 'Immobilier', droite: `${montant(vn.avant.immobilier)} → ${montant(vn.apres.immobilier)}` },
            { cle: 'd', gauche: 'Dettes', droite: `${montant(vn.avant.dettes)} → ${montant(vn.apres.dettes)}` },
          ]}
        />
      </Section>
    </>
  )
}
