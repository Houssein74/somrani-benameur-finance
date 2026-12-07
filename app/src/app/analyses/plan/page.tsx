// Notre plan : une cible par mois, figée le jour où la famille fige le plan (scénario « Vos mesures » du simulateur,
// saisons comprises), et chaque mois clos et complet comparé à sa cible. Un graphique : réel cumulé contre plan cumulé.
// Puis le passage des 12 derniers mois au plan, ligne par ligne, et l'ordre où rembourser les dettes.
import Link from 'next/link'
import { Comparatif, DouVient, Retour, Tete, Vide } from '@/components/ui'
import { Rangees, Section } from '@/components/analyse'
import { Courbes } from '@/components/graphes'
import { Message } from '@/app/reglages/Message'
import { bd } from '@/lib/db'
import { dateCourte, montant, nomMoisAnnee } from '@/lib/format'
import { lienOperations } from '@/lib/ensemble'
import { construireBase } from '@/lib/simulateur/base'
import { rangRemboursement, VERSION_MOTEUR } from '@/lib/simulateur/moteur'
import { preReglages } from '@/lib/simulateur/scenarios'
import { conclusionPlan, MOIS_DE_SUITE, passageEnCents, planPropose, SEUIL_RETARD_CENTS, suiviPlan, type MoisPlan, type PassagePlan } from '@/lib/aujourdhui/sources-plan'
import { planAction } from '../actions'

export const dynamic = 'force-dynamic'

const MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juill.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']
const court = (m: string) => `${MOIS_COURTS[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`

/** Un lien de Transactions limité aux 12 mois mesurés du passage. */
const surLaPeriode = (lien: string | undefined, p: PassagePlan) => (lien?.startsWith('/transactions') ? `${lien}${lien.includes('?') ? '&' : '?'}du=${p.debut}&au=${p.fin}` : lien)

function Passage({ p, sous }: { p: PassagePlan; sous: string }) {
  const c = passageEnCents(p)
  return (
    <Section titre={`Des 12 derniers mois au plan de ${p.an}`} sous={sous}>
      <Rangees
        lignes={[
          { cle: 'flux', gauche: <><Link href="/analyses/flux">Entré moins sorti, 12 mois mesurés</Link><span className="note b-muted"> · de {nomMoisAnnee(p.debut)} à {nomMoisAnnee(p.fin)}</span></>, droite: montant(c.flux, { signe: true }) },
          ...c.lignes.map((l) => {
            const lien = surLaPeriode(l.lien, p)
            return {
              cle: l.cle,
              gauche: (
                <>
                  {lien ? <Link href={lien}>{l.libelle}</Link> : l.libelle}
                  {l.detail && <span className="plan-detail note b-muted">{l.detail}</span>}
                </>
              ),
              droite: montant(l.cents, { signe: true }),
            }
          }),
        ]}
        total={c.budgetAn}
        signe
        libelleTotal={`Première année du plan (${p.an})`}
      />
      <p className="note plan-ecart">
        Écart entre les 12 mois mesurés et la première année du plan : <b className="b-num">{montant(c.ecart, { signe: true })}</b> par an, la somme des lignes ci-dessus.
      </p>
    </Section>
  )
}

function etatMois(m: MoisPlan): string {
  if (m.etat === 'incomplet') return `pas comparé : il manque ${m.manquants.join(', ')}`
  if (m.etat === 'vide') return 'pas comparé : aucun relevé encore'
  if (m.etat === 'en-cours') return 'en cours'
  return ''
}

export default async function Plan({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const sp = await searchParams
  const t = bd()
  const b = construireBase(t)
  if (!b)
    return (
      <>
        <Retour href="/analyses" libelle="Analyses" />
        <Vide titre="Aucune opération encore" texte="Le plan part de vos 12 derniers mois de relevés." action={<Link className="b-btn b-btn--pri" href="/deposer">Déposer un relevé</Link>} />
      </>
    )
  const sv = suiviPlan(t)
  const r = conclusionPlan(sv)
  const [mesures] = preReglages(b)
  // L'ordre de remboursement, le même que celui du simulateur : la dette la plus chère d'abord, la marge avant les
  // hypothèques qui ne coûtent pas nettement plus ; une dette qui passe après la marge se paie à son rythme.
  const tauxMarge = mesures.p.tauxMarge
  const ecart = b.base.regles?.margeAvantHypotheques
  const rang = (d: (typeof b.dettes)[number]) => (d.role === 'marge' ? tauxMarge : rangRemboursement(d.taux ?? 0, d.role === 'duplex' || d.role === 'chalet', tauxMarge, ecart))
  const ordre = b.dettes.filter((d) => d.role !== 'ignorer' && d.taux != null).sort((x, y) => rang(y) - rang(x) || (y.taux ?? 0) - (x.taux ?? 0))
  const rembourser = (
    <Section titre="Dans quel ordre rembourser" sous={`Un surplus va d’abord à la dette la plus chère, et à la marge avant les hypothèques : la marge remboursée reste disponible, un remboursement d’hypothèque en avance est limité et ne se reprend pas. Une hypothèque ne passe devant la marge (${String(tauxMarge).replace('.', ',')} %) que si elle coûte au moins ${String(ecart ?? 1).replace('.', ',')} point de plus. Une dette qui passe après la marge se paie à son rythme : la rembourser plus vite avec la marge coûterait plus. Pour rembourser une dette liée à un bien loué, empruntez dans un sous-compte à part : ses intérêts restent déductibles.`}>
      <Rangees
        lignes={ordre.map((d, i) => ({
          cle: d.compteId,
          gauche: <>{i + 1}. {d.nom}<span className="note b-muted"> · {String(d.taux).replace('.', ',')} %{d.bienId ? ' · liée à un bien' : ''}{rang(d) < tauxMarge && d.role !== 'marge' ? ' · à son rythme' : ''}</span></>,
          droite: montant(d.solde),
        }))}
      />
    </Section>
  )

  // Sans plan figé : ce que serait le plan, et le bouton qui le fige.
  if (!sv) {
    const propose = planPropose(t)
    const an1 = propose?.cibles.slice(0, 12) ?? []
    return (
      <>
        <Retour href="/analyses" libelle="Analyses" />
        <Tete
          sur="Le plan avance-t-il ?"
          titre={r.titre}
          contexte="Figer le plan enregistre une cible par mois sur 36 mois, tirée du simulateur (scénario « Vos mesures », vos budgets), saisons comprises : le boni à son mois, les grosses dépenses au mois où elles reviennent. Chaque mois clos et complet est ensuite comparé à sa cible."
        />
        <Message ok={sp.ok} erreur={sp.erreur} />
        {propose ? (
          <>
            <Section titre="Le plan, si vous le figez aujourd’hui" sous={`Surplus ou déficit visé chaque mois, de ${nomMoisAnnee(an1[0].mois)} à ${nomMoisAnnee(an1[an1.length - 1].mois)}. Les cibles ne bougent plus ensuite, même quand de nouveaux relevés arrivent.`}>
              <Rangees lignes={an1.map((m) => ({ cle: m.mois, gauche: nomMoisAnnee(m.mois), droite: montant(Math.round(m.ecart * 100), { signe: true }) }))} />
              <form action={planAction} className="plan-actions">
                <input type="hidden" name="mode" value="figer" />
                <button className="b-btn b-btn--pri" type="submit">Figer le plan</button>
              </form>
            </Section>
            {propose.passage && <Passage p={propose.passage} sous="Ce qui sépare ce que vous avez vécu sur 12 mois de la première année du plan. Chaque ligne tirée des relevés mène à ses opérations." />}
          </>
        ) : (
          <Vide titre="La projection attend la mise en route" texte="Naissances, rentes, rôle de chaque paie : sans elles, le simulateur ne projette pas, et le plan n’a pas de cible." action={<Link className="b-btn b-btn--pri" href="/reglages/mise-en-route">Terminer la mise en route</Link>} />
        )}
        {rembourser}
      </>
    )
  }

  const { plan } = sv
  const n = sv.compares.length
  const e = sv.ecartCumuleCents
  // Le graphique : la première année du plan, prolongée jusqu'au dernier mois clos si le plan est plus ancien.
  const apres = sv.mois.findIndex((m) => m.mois > sv.dernierClos)
  const jusqua = Math.min(sv.mois.length, Math.max(12, (apres < 0 ? sv.mois.length : apres) + 1))
  const fenetre = sv.mois.slice(0, jusqua)
  const clos = sv.mois.filter((m) => m.etat !== 'a-venir')
  const premier = plan.cibles[0].mois
  return (
    <>
      <Retour href="/analyses" libelle="Analyses" />
      <Tete
        sur="Le plan avance-t-il ?"
        titre={r.titre}
        chiffre={
          n ? (
            <span className="chiffre b-num">
              {montant(e, { signe: true })}
              <span className="note"> {e >= 0 ? 'd’avance' : 'de retard'} sur le plan</span>
            </span>
          ) : undefined
        }
        contexte={`Plan du ${dateCourte(plan.figeLe)}, scénario « ${plan.nom} » : une cible par mois de ${nomMoisAnnee(premier)} à ${nomMoisAnnee(plan.cibles[plan.cibles.length - 1].mois)}, saisons comprises. Seuls les mois clos dont tous les relevés sont arrivés sont comparés.`}
      />
      <Message ok={sp.ok} erreur={sp.erreur} />
      <Section titre="Réel cumulé contre plan cumulé" sous={n ? `Depuis ${nomMoisAnnee(premier)}, ${n} mois comparé${n > 1 ? 's' : ''}. Au-dessus du plan : de l’avance ; en dessous : du retard.` : `Le premier point du réel apparaît quand ${nomMoisAnnee(premier)} est clos et que ses relevés sont arrivés.`}>
        <Courbes
          etiquettes={fenetre.map((m) => court(m.mois))}
          series={[
            { nom: 'Plan cumulé', couleur: 'var(--data-ref)', valeurs: fenetre.map((m) => m.planCumuleCents), pointille: true },
            // Une série sans aucun point ferait un tracé vide : le réel n'apparaît qu'avec un premier mois comparé.
            ...(n ? [{ nom: 'Réel cumulé', couleur: 'var(--data)', valeurs: fenetre.map((m) => m.reelCumuleCents) }] : []),
          ]}
          libelle="Surplus cumulé depuis le début du plan : réel contre plan"
        />
        {sv.enAttente.length > 0 && (
          <p className="note plan-attente">
            {sv.enAttente.map((m) => `${nomMoisAnnee(m.mois)} n’est pas comparé : ${m.etat === 'vide' ? 'aucun relevé encore' : `il manque ${m.manquants.join(', ')}`}.`).join(' ')} Il compte dès que le relevé arrive. <Link href="/deposer">Déposer</Link>
          </p>
        )}
        <DouVient titre="Comment le suivi est calculé">
          <p className="note">
            Chaque mois, le réel est ce qui est entré moins ce qui est sorti des comptes chèques, cartes et marge (le flux de l’écran Flux). La cible est le surplus ou le déficit que le simulateur prévoyait pour ce mois le jour où le plan a été figé : un mois de boni vise plus haut, un mois de grosses dépenses plus bas.
          </p>
          <p className="note">
            Un mois incomplet n’est pas comparé : réel et plan avancent ensemble jusqu’à l’arrivée du relevé. Aujourd’hui signale le plan quand le retard cumulé dépasse {montant(SEUIL_RETARD_CENTS)} à la fin de {MOIS_DE_SUITE} mois comparés de suite.
          </p>
        </DouVient>
      </Section>
      {clos.length > 0 && (
        <Section titre="Mois par mois" sous="Chaque mois mène à ses opérations.">
          <Comparatif
            colonnes={['Cible', 'Réel']}
            ecart="Écart"
            lignes={clos.map((m) => ({
              libelle: (
                <>
                  <Link href={lienOperations({ mois: m.mois })}>{nomMoisAnnee(m.mois)}</Link>
                  {m.etat !== 'compare' && <span className="note b-muted"> · {etatMois(m)}</span>}
                </>
              ),
              valeurs: [montant(m.cibleCents, { signe: true }), m.reelCents != null ? montant(m.reelCents, { signe: true }) : '—'],
              ecart: m.reelCents != null ? montant(m.reelCents - m.cibleCents, { signe: true }) : '—',
            }))}
          />
        </Section>
      )}
      {plan.passage && <Passage p={plan.passage} sous={`Comment le plan a été construit le ${dateCourte(plan.figeLe)} : ce qui sépare les 12 mois mesurés alors de la première année du plan. Chaque ligne tirée des relevés mène à ses opérations.`} />}
      {rembourser}
      <Section titre="Refaire le plan" sous="Refaire recalcule les 36 cibles à partir des relevés et des budgets d’aujourd’hui. L’ancien plan reste au journal des modifications (Réglages › Système) et se rétablit par « Annuler ».">
        {plan.versionMoteur !== VERSION_MOTEUR && <p className="note b-muted">Ce plan a été figé avec une version précédente du simulateur ; le refaire applique ses corrections.</p>}
        <form action={planAction} className="plan-actions">
          <input type="hidden" name="mode" value="refaire" />
          <button className="b-btn b-btn--sec" type="submit">Refaire le plan</button>
        </form>
      </Section>
    </>
  )
}
