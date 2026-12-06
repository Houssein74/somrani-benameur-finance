// Étape 6 : ce qui s'en vient. Le mois du boni, les dépôts exceptionnels attendus, un grand achat, et (repliés) les
// réglages de la projection elle-même.
import { Section } from '@/components/analyse'
import { dateCourte, MOIS_LONGS, montant } from '@/lib/format'
import { LIBELLES_HYPOTHESES } from '@/lib/simulateur/hypotheses-io'
import { CadreEtape, Champ, ChoixAnnee, v } from '../commun'
import { Lignes } from '../champs'

export const dynamic = 'force-dynamic'

const src = (k: keyof typeof LIBELLES_HYPOTHESES) => LIBELLES_HYPOTHESES[k].source

export default async function AVenir({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const sp = await searchParams
  const an = new Date().getFullYear()
  return (
    <CadreEtape cle="a-venir" sp={sp}>
      {(b) => {
        const h = b.hypotheses
        const H = h.h.nom
        const bonis = b.sources.filter((x) => x.role === 'bn').flatMap((x) => x.exceptionnels)
        return (
          <>
            <Section titre={`Le boni de ${H}`}>
              <label className="champ">
                <span>Il arrive en</span>
                <select className="inp" name="moisBoni" defaultValue={String(h.moisBoni)} style={{ maxWidth: 200 }}>
                  {MOIS_LONGS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                </select>
                <small className="note b-muted">
                  {bonis.length ? `Vu sur vos relevés : ${bonis.map((e) => `${dateCourte(e.date)}, ${montant(e.cents)}`).join(' ; ')}. La projection le place à ce mois chaque année.` : 'Aucun boni vu sur vos relevés des 12 derniers mois.'}
                </small>
              </label>
            </Section>
            <Section titre="Des dépôts exceptionnels attendus" sous="Unités d’actions ou autre versement connu d’avance, en dollars nets, une ligne par dépôt.">
              <Lignes
                nom="rsu"
                lignes={h.rsu.map((r) => ({ mois: r.mois, montant: v(r.net) }))}
                ajouter="Ajouter un dépôt"
                vide="Aucun dépôt exceptionnel attendu."
                colonnes={[
                  { cle: 'mois', libelle: 'Mois', type: 'mois' },
                  { cle: 'montant', libelle: 'Montant net ($)', type: 'nombre', largeur: 180 },
                ]}
              />
            </Section>
            <Section titre="Un grand achat" sous="Une voiture, des travaux : la projection le paie par vos placements, puis par la marge. Laissez vide s’il n’y en a pas.">
              <div className="duo mer-duo">
                <ChoixAnnee nom="achatAn" libelle="L’année" valeur={h.achat?.an} de={an} a={an + 25} vide="aucun" />
                <Champ nom="achatMontant" libelle="Le montant, en dollars d’aujourd’hui" valeur={v(h.achat?.montant)} unite="$" />
              </div>
            </Section>
            <details className="b-card mer-regles">
              <summary>Les réglages de la projection</summary>
              <p className="note b-muted">Déjà remplis. Changez-les seulement si vous savez pourquoi.</p>
              <div className="duo mer-duo">
                <Champ nom="chaletCout" libelle="Coût fiscal du chalet (achat et rénovations)" valeur={h.chaletCout == null ? '' : v(h.chaletCout)} unite="$" aide={h.chaletCout == null ? `Vide : celui de Réglages › Comptes › Biens, ${montant(Math.round(b.params.chaletCout * 100))}.` : 'Pour l’impôt sur le gain à la vente.'} />
                <Champ nom="gainPart" libelle="Part imposable du gain en capital" valeur={v(h.fiscal.gainPart)} unite="%" largeur={140} aide={src('fiscal.gainPart')} />
                <Champ nom="gainTaux" libelle="Taux d’impôt sur ce gain" valeur={v(h.fiscal.gainTaux)} unite="%" largeur={140} aide={src('fiscal.gainTaux')} />
                <ChoixAnnee nom="anFin" libelle="Les graphiques vont jusqu’en" valeur={h.anFin} de={2030} a={2100} />
                <Champ nom="finAge" libelle="Les conseils regardent jusqu’à l’âge du plus jeune de" valeur={v(h.horizon.finAge)} unite="ans" largeur={140} aide={src('horizon.finAge')} />
                <Champ nom="esperanceVie" libelle="Les conseils comparent les options à" valeur={v(h.horizon.esperanceVie)} unite="ans" largeur={140} aide={src('horizon.esperanceVie')} />
              </div>
            </details>
          </>
        )
      }}
    </CadreEtape>
  )
}
