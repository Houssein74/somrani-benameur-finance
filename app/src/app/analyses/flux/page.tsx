import Link from 'next/link'
import { DouVient, Retour, Tete, Vide } from '@/components/ui'
import { PlusMoinsParMois } from '@/components/graphes'
import { FiabiliteMesure, MoisEnChiffres, moisLong, parMoisMesure, periodeTexte, PontFlux, Rangees, Section } from '@/components/analyse'
import { ensemble, phraseFlux } from '@/lib/ensemble'
import { montant } from '@/lib/format'

export const dynamic = 'force-dynamic'

export default function FluxEtResultat() {
  const e = ensemble()
  if (!e)
    return (
      <>
        <Retour href="/analyses" libelle="Analyses" />
        <Vide titre="Aucune opération encore" texte="Ce chiffre se mesure dès que vos relevés sont lus." action={<Link className="b-btn b-btn--pri" href="/deposer">Déposer un relevé</Link>} />
      </>
    )
  const { total } = e
  const m = e.mesure
  const marges = e.variations.filter((v) => v.type === 'marge' && v.avant != null && v.apres != null)
  const hausseMarge = marges.reduce((x, v) => x + (v.avant! - v.apres!), 0)
  // Un mois sans relevé n'est ni le plus bas, ni le plus haut, ni « sous zéro ».
  const mesures = e.parMois.filter((x) => x.etat !== 'vide')
  const tries = [...mesures].sort((a, b) => a.flux - b.flux)
  const pire = tries[0]
  const meilleur = tries[tries.length - 1]
  const sousZero = mesures.filter((x) => x.flux < 0).length
  return (
    <>
      <Retour href="/analyses" libelle="Analyses" />
      <Tete
        sur="Où va l’argent ?"
        titre={phraseFlux(total.flux, m, montant)}
        chiffre={<span className="chiffre b-num">{montant(total.flux, { signe: true })}</span>}
        contexte={`${periodeTexte(e.periode)}. Ce qui est entré dans vos comptes chèques, cartes et marge, moins ce qui en est sorti : achats, intérêts, capital remboursé et épargne compris.`}
      />
      <FiabiliteMesure m={m} />

      <Section
        titre="Chaque mois"
        sous={pire ? `${sousZero} mois sur ${m.moisMesures} sous zéro. Le plus bas : ${moisLong(pire.mois)} (${montant(pire.flux, { signe: true })}) ; le plus haut : ${moisLong(meilleur.mois)} (${montant(meilleur.flux, { signe: true })}).` : undefined}
      >
        <PlusMoinsParMois
          donnees={e.parMois.map((x) => ({ mois: x.mois, cents: x.flux }))}
          libelle="Entré moins sorti, chaque mois"
          positif="plus d’entrées que de sorties"
          negatif={marges.length ? 'plus de sorties, payées par la marge' : 'plus de sorties que d’entrées'}
          incomplets={m.incomplets}
          vides={m.vides}
        />
      </Section>

      <DouVient titre="Comprendre l’écart">
        <PontFlux e={e} />
        <Rangees
          lignes={[
            { cle: 'moyenne', gauche: `En moyenne, par mois mesuré (${m.duree})`, droite: montant(parMoisMesure(total.flux, m), { signe: true }) },
            ...(marges.length ? [{ cle: 'marges', gauche: hausseMarge >= 0 ? 'Dette de plus sur les marges, mesurée aux soldes' : 'Dette de moins sur les marges, mesurée aux soldes', droite: montant(Math.abs(hausseMarge)) }] : []),
          ]}
        />
        <p className="note">
          « Revenus moins dépenses » ({montant(total.resultat, { signe: true })} sur la période) ne compte ni le capital remboursé ni l’épargne : c’est pourquoi il diffère d’« Entré moins sorti », qui suit l’argent qui quitte vraiment vos comptes.
        </p>
        <p className="note" style={{ marginBottom: 0 }}><Link href="/analyses/reconciliation">Voir la vérification avec les soldes</Link></p>
      </DouVient>

      <Section titre="Chaque mois, en chiffres" sous="Touchez un mois pour voir ses opérations.">
        <MoisEnChiffres e={e} />
      </Section>
    </>
  )
}
