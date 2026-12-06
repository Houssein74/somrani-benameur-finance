// Étape 5 : vos enfants et leurs études. Une ligne par enfant ; le coût par an est proposé d'après vos relevés.
import { ChampMois } from '@/components/ui'
import { montant } from '@/lib/format'
import { CadreEtape, ChoixAnnee, Trouve } from '../commun'
import { Lignes } from '../champs'

export const dynamic = 'force-dynamic'

export default async function Etudes({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const sp = await searchParams
  const an = new Date().getFullYear()
  return (
    <CadreEtape cle="etudes" sp={sp}>
      {(b) => {
        const h = b.hypotheses
        const calcules = b.base.etudes ?? []
        const enCours = calcules.filter((e) => e.mesureAn > 0).length
        const propose = Math.round(b.mesure.etudes / Math.max(1, enCours))
        const lignes = h.etudes.map((e, i) => {
          const cout = e.coutAn ?? calcules[i]?.coutAn ?? propose
          return { nom: e.nom, debut: String(e.debut), annees: String(e.annees), cout: cout ? String(cout) : '', 'cout-propose': e.coutAn != null ? '' : String(cout) }
        })
        const de = Math.min(an - 6, ...h.etudes.map((e) => e.debut))
        const annees = Array.from({ length: an + 15 - de }, (_, i) => de + i).map((x) => ({ valeur: String(x), libelle: `septembre ${x}` }))
        return (
          <>
            {b.mesure.etudes > 0 && (
              <Trouve libelle="Frais d’études vus sur vos relevés, 12 derniers mois" valeur={montant(Math.round(b.mesure.etudes * 100))} source={`scolarité, cégep, université${enCours > 1 ? ` ; ${enCours} enfants aux études, soit ${montant(propose * 100)} chacun` : ''}`} />
            )}
            <Lignes
              nom="etude"
              lignes={lignes}
              ajouter="Ajouter un enfant"
              vide="Aucun enfant aux études dans la projection."
              caches={[{ cle: 'cout-propose', defaut: propose ? String(propose) : '' }]}
              colonnes={[
                { cle: 'nom', libelle: 'Prénom', type: 'texte', largeur: 220 },
                { cle: 'debut', libelle: 'Première rentrée', type: 'choix', options: annees, largeur: 220 },
                { cle: 'annees', libelle: 'Nombre d’années', type: 'choix', options: Array.from({ length: 10 }, (_, i) => ({ valeur: String(i + 1), libelle: `${i + 1} an${i ? 's' : ''}` })), defaut: '4', largeur: 160 },
                { cle: 'cout', libelle: 'Coût par an ($)', type: 'nombre', defaut: propose ? String(propose) : '', largeur: 180, aide: 'Proposé d’après vos relevés. Laissé tel quel, il suit vos relevés.' },
              ]}
            />
            <div className="duo mer-duo">
              <div className="champ">
                <span>Dernier mois des allocations familiales</span>
                <ChampMois name="allocFin" defaultValue={h.allocFin} libelle="Dernier mois des allocations familiales" debut={an - 1} fin={an + 20} />
                <small className="note b-muted">Le mois des 18 ans de la plus jeune.</small>
              </div>
              <ChoixAnnee nom="reeeFinAn" libelle="Dernière année de cotisation au REEE" valeur={h.reeeFinAn} de={an - 1} a={an + 20} vide="pas de REEE" />
            </div>
          </>
        )
      }}
    </CadreEtape>
  )
}
