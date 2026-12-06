// Étape 1 : vous deux. Prénoms (déjà connus de l'app), naissances, retraite visée.
import Link from 'next/link'
import { ChampMois } from '@/components/ui'
import { CadreEtape, ChoixAnnee } from '../commun'

export const dynamic = 'force-dynamic'

export default async function VousDeux({ searchParams }: { searchParams: Promise<{ ok?: string; erreur?: string }> }) {
  const sp = await searchParams
  const an = new Date().getFullYear()
  return (
    <CadreEtape cle="vous-deux" sp={sp}>
      {(b) => {
        const h = b.hypotheses
        return (
          <>
            <div className="duo mer-duo">
              <section className="b-card mer-bloc">
                <label className="champ">
                  <span>Prénom</span>
                  <input className="inp" name="hNom" defaultValue={h.h.nom} autoComplete="off" />
                </label>
                <div className="champ">
                  <span>Mois de naissance de {h.h.nom}</span>
                  <ChampMois name="hNaissance" defaultValue={h.h.naissance} libelle={`Naissance de ${h.h.nom}`} debut={an - 90} fin={an - 15} />
                  <small className="note b-muted">Il fixe l’année de ses 65 ans.</small>
                </div>
                <label className="champ">
                  <span>Âge de retraite visé</span>
                  <select className="inp" name="hRetraiteAge" defaultValue={String(h.h.retraiteAge ?? 65)} style={{ maxWidth: 200 }}>
                    {Array.from({ length: 26 }, (_, i) => 50 + i).map((x) => <option key={x} value={x}>{x} ans</option>)}
                  </select>
                  <small className="note b-muted">Le simulateur part de cet âge ; vous pourrez en comparer d’autres.</small>
                </label>
              </section>
              <section className="b-card mer-bloc">
                <label className="champ">
                  <span>Prénom</span>
                  <input className="inp" name="dNom" defaultValue={h.d.nom} autoComplete="off" />
                </label>
                <div className="champ">
                  <span>Mois de naissance de {h.d.nom}</span>
                  <ChampMois name="dNaissance" defaultValue={h.d.naissance ?? ''} libelle={`Naissance de ${h.d.nom}`} debut={an - 90} fin={an - 15} />
                  <small className="note b-muted">Il fixe l’année de ses 65 ans{h.rentes.d65 ? ` (${h.rentes.d65})` : ''}.</small>
                </div>
                <ChoixAnnee nom="dDep" libelle={`Année où ${h.d.nom} prend sa retraite`} valeur={h.rentes.dDep} de={an} a={an + 30} vide="pas encore décidé" aide="Sa rente dépend de l’année de départ (étape Vos rentes)." />
              </section>
            </div>
            <p className="note b-muted" style={{ margin: 0 }}>
              L’âge où commencer la rente du Québec et la pension de vieillesse ne se fixe pas ici : la question <Link href="/patrimoine/simulateur?question=rentes">« Quand commencer nos rentes ? »</Link> compare les âges pour vous.
            </p>
          </>
        )
      }}
    </CadreEtape>
  )
}
