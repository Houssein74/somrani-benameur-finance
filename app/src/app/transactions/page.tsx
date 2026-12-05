import { Tete, Vide } from '@/components/ui'
import { operations } from '@/lib/requetes'
import { dateCourte, montant } from '@/lib/format'

export default function Transactions() {
  const ops = operations()
  if (!ops.length)
    return (
      <>
        <div className="topline"><span className="note">Transactions</span></div>
        <Vide icone="transactions" titre="Aucune opération" texte="Les opérations apparaîtront ici après vos premiers dépôts. En mode démo, une famille fictive remplit cet écran." />
      </>
    )
  const parMois = new Map<string, typeof ops>()
  for (const r of ops) {
    const m = r.o.dateOperation.slice(0, 7)
    parMois.set(m, [...(parMois.get(m) ?? []), r])
  }
  return (
    <>
      <div className="topline"><span className="note">Transactions</span></div>
      <Tete titre={`${ops.length} opérations, les plus récentes d’abord`} contexte="En lecture seule pour l’instant : la recherche, les filtres et les corrections arrivent avec le lot 1. Pour donner une catégorie à un marchand, passez par Classer." />
      {[...parMois.entries()].map(([m, rows]) => (
        <section key={m}>
          <h2 className="titre-section mois-h">{dateCourte(m + '-01').replace(/^1 /, '')}</h2>
          <ul className="ops b-card">
            {rows.map((r) => (
              <li key={r.o.id}>
                <span className="d note b-muted">{dateCourte(r.o.dateOperation).replace(/ \d{4}$/, '')}</span>
                <span className="x">
                  <span className="corps">{r.o.descriptionMasquee}</span>
                  <span className="note b-muted">{r.categorie ?? 'À classer'} · {r.compte}</span>
                </span>
                <span className="m b-num">{montant(r.o.montantCents, { decimales: true, signe: true })}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}
