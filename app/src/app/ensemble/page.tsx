import Link from 'next/link'
import { Etiquette, Retour, Tete, Vide } from '@/components/ui'
import { RevenusDepensesParMois } from '@/components/graphes'
import { ensemble, NOM_TYPE, type Poste, type Solde, type Variation } from '@/lib/ensemble'
import { LIGNES_DU_PONT } from '@/lib/ledger/definitions'
import { dateCourte, montant } from '@/lib/format'
import { Tuiles } from '@/components/tuiles'

export const dynamic = 'force-dynamic'

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
const moisLong = (m: string) => `${MOIS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`
const nomCompte = (x: Solde | Variation) => `${x.nom}${x.derniers4 ? ` ··${x.derniers4}` : ''}`

function Postes({ postes, total }: { postes: Poste[]; total: number }) {
  const max = Math.max(1, ...postes.map((p) => p.cents))
  return (
    <div className="g-rows">
      {postes.map((p) => (
        <div className="g-row" key={p.id}>
          <span className="g-lab">{p.id === 'sans-categorie' ? <Link href="/classer">{p.nom}</Link> : p.nom}</span>
          <span className="g-val">
            {montant(p.cents)} <span className="note b-muted">· {montant(Math.round(p.cents / 12))}/mois</span>
          </span>
          <span className="g-track" aria-hidden>
            <span className="g-bar" style={{ width: `${(p.cents / max) * 100}%`, background: 'var(--data)' }} />
          </span>
        </div>
      ))}
      <p className="note b-muted" style={{ margin: 0 }}>Total {montant(total)}, soit {montant(Math.round(total / 12))} par mois en moyenne.</p>
    </div>
  )
}

function Rangees({ lignes, total, libelleTotal, signe }: { lignes: { cle: string; gauche: React.ReactNode; droite: React.ReactNode }[]; total?: number; libelleTotal?: string; signe?: boolean }) {
  return (
    <div className="b-rows">
      {lignes.map((l) => (
        <div key={l.cle}>
          <span>{l.gauche}</span>
          <span className="b-num">{l.droite}</span>
        </div>
      ))}
      {total != null && (
        <div className="is-total">
          <span>{libelleTotal}</span>
          <span className="b-num">{montant(total, { signe })}</span>
        </div>
      )}
    </div>
  )
}

export default function VueDensemble() {
  const e = ensemble()
  if (!e)
    return (
      <>
        <Retour href="/" libelle="Aujourd’hui" />
        <Vide titre="Aucune opération encore" texte="La vue d’ensemble se remplit dès que vos relevés sont lus." action={<Link className="b-btn b-btn--pri" href="/deposer">Déposer un relevé</Link>} />
      </>
    )
  const { total, periode } = e
  const sortie = total.flux < 0
  const parMoisMoyen = Math.round(Math.abs(total.flux) / 12)
  const sousDeZero = e.parMois.filter((m) => m.resultat < 0).length
  const connues = e.variations.filter((v) => v.avant != null && v.apres != null)
  const totalVariations = connues.reduce((x, v) => x + v.apres! - v.avant!, 0)
  const ecart = total.flux - totalVariations
  // Le compte où se retrouve l'essentiel du flux (chez vous, la marge où arrivent les paies et d'où partent les paiements de carte).
  const reservoir = connues.length > 1 && totalVariations ? connues.find((v) => v.type === 'marge' && (v.apres! - v.avant!) / totalVariations >= 0.75) : undefined
  return (
    <>
      <Retour href="/" libelle="Aujourd’hui" />
      <Tete
        titre={sortie ? `Sur 12 mois, il est sorti de vos comptes ${montant(parMoisMoyen)} de plus qu’il n’est entré, chaque mois` : `Sur 12 mois, il est entré dans vos comptes ${montant(parMoisMoyen)} de plus qu’il n’est sorti, chaque mois`}
        chiffre={<span className="chiffre b-num">{montant(total.flux, { signe: true })}</span>}
        contexte={`Comptes chèques, cartes et marge, de ${moisLong(periode.debut)} à ${moisLong(periode.fin)}. Le résultat, revenus ${montant(total.revenus)} moins dépenses ${montant(total.depenses)}, est de ${montant(total.resultat, { signe: true })} (${sousDeZero} mois sur 12 sous zéro). L’écart entre les deux est expliqué juste en dessous.`}
      />

      <Tuiles e={e} />
      <section className="b-card" style={{ marginBottom: 16 }}>
        <h2 className="titre-section">Du résultat au flux</h2>
        <p className="b-sub note">Le capital remboursé et l’épargne ne sont pas des dépenses : ils enrichissent la famille. Mais cet argent sort quand même de vos comptes.</p>
        <Rangees
          lignes={[
            { cle: 'resultat', gauche: 'Résultat : revenus moins dépenses', droite: montant(total.resultat, { signe: true }) },
            ...e.pont.map((l) => ({ cle: l.cle, gauche: LIGNES_DU_PONT[l.cle], droite: montant(l.cents, { signe: true }) })),
          ]}
          total={total.flux}
          signe
          libelleTotal="Flux des comptes chèques, cartes et marge"
        />
        <h3 className="titre-carte" style={{ margin: '16px 0 4px' }}>Où le flux a laissé sa trace</h3>
        <p className="b-sub note">Solde de chaque compte la veille de {moisLong(periode.debut)} et le dernier jour de {moisLong(periode.fin)}, mesuré à ces dates : le relevé le plus proche, ajusté des opérations entre les deux. Pour une marge ou une carte, un solde qui baisse est une dette qui monte.</p>
        {reservoir && (
          <p className="corps" style={{ margin: '0 0 8px' }}>
            {Math.round(((reservoir.apres! - reservoir.avant!) / totalVariations) * 100)} % de la variation se retrouve dans {nomCompte(reservoir)} : c’est là que l’argent finit par se compenser, et sa hausse, c’est le déficit des 12 mois.
          </p>
        )}
        <Rangees
          lignes={e.variations.map((v) => ({
            cle: v.compteId,
            gauche: (
              <>
                {nomCompte(v)}
                <span className="note b-muted" style={{ display: 'block' }}>
                  {NOM_TYPE[v.type]} · {v.avant != null ? montant(v.avant) : 'solde de départ inconnu'} → {v.apres != null ? montant(v.apres) : 'solde de fin inconnu'}
                  {v.avant != null && v.apres != null && v.type === 'marge' && v.apres !== v.avant ? ` · dette ${v.apres < v.avant ? 'en hausse' : 'en baisse'} de ${montant(Math.abs(v.apres - v.avant))}` : ''}
                </span>
                {v.type === 'carte' && v.paiements >= 12 && (
                  <span className="note b-muted" style={{ display: 'block' }}>
                    Payée {v.paiements} fois en 12 mois : son solde, ce sont les achats depuis le dernier paiement. Il varie selon le jour où on le mesure, ce n’est pas une dette qui s’accumule.
                  </span>
                )}
                {v.type === 'carte' && v.paiements < 12 && v.avant != null && v.apres != null && v.apres !== v.avant && (
                  <span className="note b-muted" style={{ display: 'block' }}>
                    Solde dû {v.apres < v.avant ? 'en hausse' : 'en baisse'} de {montant(Math.abs(v.apres - v.avant))}.
                  </span>
                )}
                {v.couvertures > 0 && (
                  <span className="note b-muted" style={{ display: 'block' }}>
                    Lié à une marge : {v.couvertures} découvert{v.couvertures > 1 ? 's' : ''} couvert{v.couvertures > 1 ? 's' : ''} automatiquement, comptés comme transferts, ni revenus ni dépenses.
                  </span>
                )}
              </>
            ),
            droite: v.avant != null && v.apres != null ? montant(v.apres - v.avant, { signe: true }) : '—',
          }))}
          total={connues.length ? totalVariations : undefined}
          signe
          libelleTotal="Total des variations"
        />
        {connues.length < e.variations.length && (
          <p className="note b-muted" style={{ marginBottom: 0 }}>
            {e.variations.length - connues.length} compte(s) sans solde au début ou à la fin de la période : leur variation n’est pas comptée.
          </p>
        )}
        {connues.length === e.variations.length && Math.abs(ecart) >= 10_000 && (
          <p className="note b-muted" style={{ marginBottom: 0 }}>
            Écart de {montant(ecart, { signe: true })} avec le flux : un relevé manque, ou une opération est inscrite un autre jour que celui de l’achat.
          </p>
        )}
      </section>

      <section className="b-card" style={{ marginBottom: 16 }}>
        <h2 className="titre-section">Chaque mois</h2>
        <p className="b-sub note">Survolez ou touchez un mois pour voir ses montants.</p>
        <RevenusDepensesParMois donnees={e.parMois} />
        <details style={{ marginTop: 12 }}>
          <summary className="note">Voir les chiffres</summary>
          <div className="tw">
            <table className="note" style={{ width: '100%', borderCollapse: 'collapse', marginTop: 8 }}>
              <thead>
                <tr><th style={{ textAlign: 'left' }}>Mois</th><th style={{ textAlign: 'right' }}>Revenus</th><th style={{ textAlign: 'right' }}>Dépenses</th><th style={{ textAlign: 'right' }}>Résultat</th><th style={{ textAlign: 'right' }}>Flux</th></tr>
              </thead>
              <tbody>
                {e.parMois.map((m) => (
                  <tr key={m.mois}>
                    <td>{moisLong(m.mois)}</td>
                    <td className="b-num" style={{ textAlign: 'right' }}>{montant(m.revenus)}</td>
                    <td className="b-num" style={{ textAlign: 'right' }}>{montant(m.depenses)}</td>
                    <td className="b-num" style={{ textAlign: 'right' }}>{montant(m.resultat, { signe: true })}</td>
                    <td className="b-num" style={{ textAlign: 'right' }}>{montant(m.flux, { signe: true })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>

      <div className="cote" style={{ marginBottom: 16 }}>
        <section className="b-card">
          <h2 className="titre-section">Où va l’argent</h2>
          <p className="b-sub note">Dépenses des 12 mois, par catégorie. Les intérêts y sont ; le capital remboursé et l’épargne n’y sont pas.</p>
          <Postes postes={e.depenses} total={total.depenses} />
        </section>
        <section className="b-card">
          <h2 className="titre-section">D’où il vient</h2>
          <p className="b-sub note">Revenus des 12 mois, par catégorie.</p>
          <Postes postes={e.revenus} total={total.revenus} />
        </section>
      </div>

      <section className="b-card" style={{ marginBottom: 16 }}>
        <h2 className="titre-section">Ce que vous devez</h2>
        <p className="b-sub note">
          Dernier solde connu de chaque dette. Intérêts payés sur 12 mois : {montant(total.interets)}
          {e.interetsEstimes && <> <Etiquette type="estime" /></>}, soit {montant(Math.round(total.interets / 12))} par mois.
        </p>
        <Rangees
          lignes={e.dettes.map((x) => ({
            cle: x.compteId,
            gauche: (
              <>
                {nomCompte(x)}
                <span className="note b-muted" style={{ display: 'block' }}>
                  {NOM_TYPE[x.type]}{x.taux != null ? ` · ${String(x.taux).replace('.', ',')} %` : ''} · au {dateCourte(x.date)}
                </span>
              </>
            ),
            droite: montant(-x.cents),
          }))}
          total={e.valeurNette.dettes}
          libelleTotal="Total des dettes"
        />
      </section>

      <section className="b-card" style={{ marginBottom: 16 }}>
        <h2 className="titre-section">Ce que vous possédez</h2>
        <p className="b-sub note">Placements et comptes au dernier relevé ; immobilier à la dernière valeur entrée.</p>
        <Rangees
          lignes={[
            ...e.biens.map((b) => ({
              cle: `bien-${b.id}`,
              gauche: (
                <>
                  {b.nom}
                  <span className="note b-muted" style={{ display: 'block' }}>
                    {b.source === 'evaluation' ? 'Évaluation' : b.source === 'role_municipal' ? 'Rôle municipal' : 'Votre estimation'} du {dateCourte(b.date)}
                  </span>
                </>
              ),
              droite: montant(b.cents),
            })),
            ...e.avoirs.map((x) => ({
              cle: x.compteId,
              gauche: (
                <>
                  {nomCompte(x)}
                  <span className="note b-muted" style={{ display: 'block' }}>{NOM_TYPE[x.type]} · {x.institution} · au {dateCourte(x.date)}</span>
                </>
              ),
              droite: montant(x.cents),
            })),
          ]}
          total={e.valeurNette.avoirs + e.valeurNette.immobilier}
          libelleTotal="Total de ce que vous possédez"
        />
        {!e.biens.length && (
          <p className="note b-muted" style={{ marginBottom: 0 }}>
            Le duplex et le chalet n’ont pas encore de valeur. Entrez-la dans <Link href="/reglages/comptes">Réglages › Comptes › Biens</Link>.
          </p>
        )}
      </section>

      <section className="b-card" style={{ marginBottom: 16 }}>
        <h2 className="titre-section">Valeur nette</h2>
        <div className="b-fig" style={{ margin: '4px 0 8px' }}>
          <span className="chiffre-moyen b-num">{montant(e.valeurNette.nette, { signe: true })}</span>
        </div>
        <Rangees
          lignes={[
            { cle: 'imm', gauche: 'Immobilier', droite: montant(e.valeurNette.immobilier) },
            { cle: 'av', gauche: 'Placements et comptes', droite: montant(e.valeurNette.avoirs) },
            { cle: 'det', gauche: 'Moins les dettes', droite: montant(-e.valeurNette.dettes) },
          ]}
        />
        <p className="note b-muted" style={{ marginBottom: 0 }}>Chaque solde est daté : un compte dont le dernier relevé est ancien pèse avec sa valeur d’alors.</p>
      </section>
    </>
  )
}
