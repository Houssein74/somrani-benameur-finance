// Étape 3 : vos rentes. Les règles connues des deux régimes arrivent remplies et expliquées ; il ne reste que ce
// qui vient d'un relevé personnel. Les âges de début des rentes publiques se choisissent ailleurs (« Quand commencer
// nos rentes ? »).
import Link from 'next/link'
import { Section } from '@/components/analyse'
import { LIBELLES_HYPOTHESES } from '@/lib/simulateur/hypotheses-io'
import { CadreEtape, Champ, v } from '../commun'
import { Lignes } from '../champs'

export const dynamic = 'force-dynamic'

const src = (k: keyof typeof LIBELLES_HYPOTHESES) => LIBELLES_HYPOTHESES[k].source

export default async function Rentes({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const sp = await searchParams
  return (
    <CadreEtape cle="rentes" sp={sp}>
      {(b) => {
        const h = b.hypotheses
        const H = h.h.nom
        const D = h.d.nom
        const r = h.rentes
        const g = h.regimes
        const ans = [...new Set([...r.hecPre.map((p) => p[0]), ...r.hecPost.map((p) => p[0])])].sort((x, y) => x - y)
        const lignes = ans.map((an) => ({ an: String(an), avant: v(r.hecPre.find((p) => p[0] === an)?.[1]), apres: v(r.hecPost.find((p) => p[0] === an)?.[1]) }))
        return (
          <>
            <Section titre={`Le régime de retraite de ${H} (employeur)`} sous="Deux chiffres de son relevé annuel du régime. Le reste est déjà connu.">
              <div className="duo mer-duo">
                <Champ nom="bn65" libelle="Rente estimée à 65 ans" valeur={v(r.bn65)} unite="$ par an" aide="Relevé annuel : « rente estimée à 65 ans », en dollars d’aujourd’hui." />
                <Champ nom="serviceA65" libelle="Années de participation créditées, à 65 ans" valeur={v(h.h.serviceA65)} unite="ans" largeur={160} aide="Relevé annuel : années de service créditées, comptées jusqu’à 65 ans." />
              </div>
              <Champ nom="autreH" libelle={`Autre rente de ${H} dès 65 ans (ancien employeur, par exemple le RRUM)`} valeur={v(r.autreH ?? 0)} unite="$ par an" aide="Le relevé de cet autre régime : la rente payable à 65 ans. Vide ou 0 : aucune. Indexée ensuite comme le RRUM." />
              <Champ nom="cotRegH" libelle={`Cotisation REER retenue sur la paie de ${H}`} valeur={v(r.cotRegH ?? 0)} unite="$ par an" aide="Par exemple le régime d’actions de l’employeur : cotisation par paie × 26, plus la part de l’employeur. Elle va au REER chaque mois jusqu’à la retraite ; la paie nette l’exclut déjà. Vide ou 0 : aucune." />
              <details className="mer-regles">
                <summary>Les règles du régime, déjà remplies</summary>
                <p className="note b-muted">D’après la brochure du régime. Changez-les seulement si votre relevé dit autre chose.</p>
                <div className="duo mer-duo">
                  <Champ nom="hRed" libelle="Réduction par année de retraite avant 65 ans" valeur={v(r.hRed || 4)} unite="%" largeur={140} aide={src('rentes.hRed')} />
                  <Champ nom="bnIndex" libelle="Indexation une fois la rente versée" valeur={String(g.bnIndex).replace('.', ',')} unite="% par an" largeur={160} aide={src('regimes.bnIndex')} />
                  <Champ nom="bnReductionConjoint" libelle="Réduction pour la rente au conjoint" valeur={String(g.bnReductionConjoint).replace('.', ',')} unite="%" largeur={140} aide={src('regimes.bnReductionConjoint')} />
                </div>
              </details>
            </Section>
            <Section titre={`Le régime de retraite de ${D} (RRUM)`} sous="Son relevé de rente donne la rente selon l’année de départ : une ligne par année qu’il montre. La projection relie les points entre eux.">
              <Lignes
                nom="rrum"
                lignes={lignes}
                ajouter="Ajouter une année de départ"
                vide="Aucune ligne : sans rente du RRUM dans la projection."
                colonnes={[
                  { cle: 'an', libelle: 'Départ en', type: 'nombre', largeur: 120 },
                  { cle: 'avant', libelle: 'Rente avant 65 ans ($ par an)', type: 'nombre', largeur: 200 },
                  { cle: 'apres', libelle: 'Rente dès 65 ans ($ par an)', type: 'nombre', largeur: 200 },
                ]}
              />
              <Champ nom="rrumPartAvant2025" libelle="Part de son service d’avant 2025" valeur={g.rrumPartAvant2025 == null ? '' : String(g.rrumPartAvant2025).replace('.', ',')} unite="%" largeur={140} aide="Relevé du RRUM : années de service avant 2025 sur le total. Vide : inconnue, l’indexation retenue est 1,75 %." />
              <details className="mer-regles">
                <summary>L’indexation du RRUM, déjà remplie</summary>
                <p className="note b-muted">Le RRUM indexe la rente chaque 1er janvier, en partie. Taux de 2026.</p>
                <div className="duo mer-duo">
                  <Champ nom="rrumAvant2025" libelle="Service d’avant 2025" valeur={String(g.rrumAvant2025).replace('.', ',')} unite="% par an" largeur={160} aide={src('regimes.rrumAvant2025')} />
                  <Champ nom="rrumDepuis2025" libelle="Service depuis 2025" valeur={String(g.rrumDepuis2025).replace('.', ',')} unite="% par an" largeur={160} aide={src('regimes.rrumDepuis2025')} />
                </div>
              </details>
            </Section>
            <Section titre="Les rentes publiques" sous="Les montants à 65 ans, en dollars d’aujourd’hui. Rente du Québec : Retraite Québec, Mon dossier, relevé de participation. Pension de la Sécurité de la vieillesse : Service Canada, Mon dossier.">
              <div className="duo mer-duo">
                <Champ nom="rrqH" libelle={`Rente du Québec de ${H}`} valeur={v(r.rrqH)} unite="$ par an" />
                <Champ nom="dRrq" libelle={`Rente du Québec de ${D}`} valeur={v(r.dRrq)} unite="$ par an" />
                <Champ nom="psvH" libelle={`Pension de vieillesse de ${H}`} valeur={v(r.psvH)} unite="$ par an" />
                <Champ nom="dPsv" libelle={`Pension de vieillesse de ${D}`} valeur={v(r.dPsv)} unite="$ par an" />
              </div>
              <p className="note b-muted" style={{ margin: 0 }}>
                À quel âge les commencer ? La question <Link href="/patrimoine/simulateur?question=rentes">« Quand commencer nos rentes ? »</Link> compare les âges et recommande.
              </p>
            </Section>
            <Section titre="L’impôt à la retraite">
              <Champ nom="impotRetraite" libelle="Impôt moyen sur vos revenus de retraite" valeur={String(h.fiscal.impotRetraite).replace('.', ',')} unite="%" largeur={140} aide={src('fiscal.impotRetraite')} />
            </Section>
          </>
        )
      }}
    </CadreEtape>
  )
}
