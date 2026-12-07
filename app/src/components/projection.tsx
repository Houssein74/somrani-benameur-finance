'use client'
// Les graphiques de projection du simulateur, un à la fois, en trois onglets : chaque année (surplus ou déficit,
// ouvert par défaut), les dettes compte par compte, la valeur nette. Chaque titre dit le message ; la bande montre
// ce que change un taux 1 point plus bas ou plus haut (dettes) ou un rendement différent (valeur nette).
import { useMemo, useState } from 'react'
import { lancer, type Base, type Resultat } from '@/lib/simulateur/moteur'
import type { Leviers } from '@/lib/simulateur/scenarios'
import { variantesTaux } from '@/lib/simulateur/lecture'
import { AiresEmpilees, SurplusParAn, kd, type BandeEmpilee, type Repere } from '@/components/graphes-projection'
import { Comparatif, DouVient } from '@/components/ui'
import { K, M, MOIS, pct, quand } from '@/components/simulateur-commun'

const NB = ' '
const nf = (d: number) => new Intl.NumberFormat('fr-CA', { minimumFractionDigits: d, maximumFractionDigits: d })

type Dollars = 'annee' | 'auj'
type Onglet = 'annee' | 'dettes' | 'vn'

/** Un instant du calendrier du moteur (t) en années : 2039,5 = début juillet 2039. */
const enAns = (S: Resultat, t: number) => S.cal.yrOf(t) + (S.cal.moOf(t) - 1) / 12

export function reperes(S: Resultat, base: Base): Repere[] {
  const r: Repere[] = [
    { x: enAns(S, S.R.tH), mot: `Retraite de ${base.h.nom}` },
    { x: enAns(S, S.R.tD), mot: `Retraite de ${base.d.nom}` },
  ]
  if (S.vente) r.push({ x: S.vente.an + 0.5, mot: 'Vente du chalet' })
  return r
}

export function Projection({ base, p, S, refS, refNom }: { base: Base; p: Leviers; S: Resultat; refS: Resultat; refNom: string }) {
  const [unite, setUnite] = useState<Dollars>('annee')
  const [onglet, setOnglet] = useState<Onglet>('annee')
  const variantes = useMemo(() => {
    const v = variantesTaux(p)
    return { bas: lancer(base, v.bas).S, haut: lancer(base, v.haut).S }
  }, [base, p])
  const rendBas = useMemo(() => lancer(base, { ...p, rend: Math.max(0, p.rend - 2) }).S, [base, p])
  const rendHaut = useMemo(() => lancer(base, { ...p, rend: p.rend + 2 }).S, [base, p])

  const t0 = enAns(S, 0)
  const domaine: [number, number] = [t0, S.cal.yrOf(S.cal.T) + 1]
  const xs = [t0, ...S.years.map((y) => y.an + 1)]
  // En dollars d'aujourd'hui : chaque montant divisé par l'inflation depuis le premier mois simulé.
  const defl = (an: number) => (unite === 'auj' ? Math.pow(1 + p.infl / 100, Math.max(0, an - t0)) : 1)
  const serie = (R: Resultat, f: (y: { totalDettes: number; valeurNette: number; enreg: number; libres: number; immo: number; dettes: Record<string, number> }) => number) =>
    [f(R.init), ...R.years.map(f)].map((v, i) => v / defl(xs[i]))
  const titres = ['Aujourd’hui', ...S.years.map((y) => `Fin ${y.an}${y.ageH ? ` · ${base.h.nom} ${y.ageH} ans` : ''}`)]
  const rep = reperes(S, base)
  const nomsPrets = Object.fromEntries(base.dettes.prets.map((x) => [x.id, x.nom]))

  // Dettes, compte par compte : une couleur par dette, fixée par la dette (jamais par son rang), pour qu'elle garde
  // la sienne d'un scénario à l'autre. Six couleurs ; au-delà, les prêts reprennent la dernière.
  const cles = ['marge', 'duplex', 'chalet', ...base.dettes.prets.map((x) => x.id), 'courtage']
  const noms: Record<string, string> = { marge: 'Marge de crédit', duplex: 'Hypothèques du duplex', chalet: 'Hypothèque du chalet', courtage: 'Compte sur marge', ...nomsPrets }
  const couleurDe = (k: string) => `var(--serie-${Math.min(6, cles.indexOf(k) + 1)})`
  const bandesDettes: BandeEmpilee[] = cles
    .filter((k) => [S.init, ...S.years].some((y) => (y.dettes[k] ?? 0) >= 1))
    .map((k) => ({ nom: noms[k] ?? k, couleur: couleurDe(k), opacite: 0.85, valeurs: serie(S, (y) => y.dettes[k] ?? 0) }))
  const finS = S.libre
  const finRef = refS.libre
  const titreDettes = S.atRet && S.atRet.dettes > 1
    ? `Il resterait ${kd(S.atRet.dettes)} de dettes à la retraite de ${base.h.nom}${refS.atRet ? `, contre ${kd(refS.atRet.dettes)} si « ${refNom} »` : ''}`
    : `Sans dette en ${quand(S, finS)}${finRef != null && finS != null && finRef > finS ? `, ${Math.round((finRef - finS) / 12)} ans plus tôt que « ${refNom} »` : finRef == null ? `, alors que « ${refNom} » en laisse en ${S.cal.yrOf(S.cal.T)}` : ''}`

  // Avoirs : une couleur par avoir, adoucie ; la valeur nette en trait d'accent par-dessus, avec sa bande.
  const bandesAvoirs: BandeEmpilee[] = [
    { nom: 'Immobilier', couleur: 'var(--serie-6)', opacite: 0.55, valeurs: serie(S, (y) => y.immo) },
    { nom: 'CRI et REER', couleur: 'var(--serie-3)', opacite: 0.55, valeurs: serie(S, (y) => y.enreg) },
    { nom: 'Placements libres', couleur: 'var(--serie-4)', opacite: 0.55, valeurs: serie(S, (y) => y.libres) },
  ]
  const vnRet = S.atRet ? S.atRet.vn / (unite === 'auj' ? Math.pow(1 + p.infl / 100, S.atRet.t / 12) : 1) : null

  // Surplus ou déficit de chaque année.
  const barres = S.years.map((y, i) => {
    const de = i === 0 ? t0 : y.an
    const r = refS.years.find((x) => x.an === y.an)
    const f = defl(y.an + 0.5)
    const partielle = de > y.an
    return {
      an: y.an,
      de,
      a: y.an + 1,
      v: y.ecart / f,
      ref: r ? r.ecart / f : undefined,
      titre: partielle ? `${MOIS[S.cal.moOf(0) - 1]} à déc. ${y.an} seulement` : String(y.an),
      details: [
        ['Par mois', M(y.ecart / f / ((y.an + 1 - de) * 12))],
        ['Revenus nets', kd(y.revenus / f)],
        ['Dépenses de vie et épargne', kd(-(y.vie + y.reee) / f)],
        ['Paiements de dettes', kd(-y.dette / f)],
      ] as [string, string][],
    }
  })
  const pleines = S.years.filter((y) => y.an >= S.cal.yrOf(1))
  const deficits = pleines.filter((y) => y.ecart < -1)
  const dernierDeficit = deficits.length ? deficits[deficits.length - 1].an : null
  const titreSurplus = !deficits.length
    ? 'Un surplus chaque année'
    : deficits.length === pleines.length
      ? 'Un déficit chaque année, payé par la marge'
      : dernierDeficit != null && pleines.filter((y) => y.an <= dernierDeficit).every((y) => y.ecart < -1)
        ? `Un déficit jusqu’en ${dernierDeficit}, puis un surplus chaque année`
        : `${deficits.length} années en déficit sur ${pleines.length}, payées par la marge`

  // Les dettes, une par une.
  const D = base.dettes
  const paye = (R: Resultat, k: string) => {
    if (k === 'chalet' && R.vente && R.fins.chalet != null && R.cal.yrOf(R.fins.chalet) === R.vente.an) return `vente, juill. ${R.vente.an}`
    if (R.p.pretsParMarge.includes(k)) return 'par la marge'
    if (k === 'marge' && R.p.fusion) return 'fusionnée'
    return quand(R, R.fins[k])
  }
  // Le taux que la projection applique vraiment : celui d'aujourd'hui, puis le taux supposé après une vraie fin de terme.
  const tauxPuis = (avant: number, apres: number, tTerme: number | undefined) =>
    tTerme != null && tTerme >= 0 && tTerme <= S.cal.T && Math.abs(apres - avant) >= 0.005 ? `${pct(avant, 2)}, puis ${pct(apres, 2)} dès ${quand(S, tTerme)}` : pct(avant, 2)
  const lignesDettes = [
    { k: 'marge', nom: noms.marge, solde: D.marge, taux: pct(p.tauxMarge, 2), paiement: 'intérêts seulement' },
    { k: 'duplex', nom: noms.duplex, solde: D.teu, taux: tauxPuis(p.tauxTeu, p.tauxApres, D.teuRenouvellementT), paiement: M(D.teuP) },
    { k: 'chalet', nom: noms.chalet, solde: D.chalet, taux: tauxPuis(D.chaletTaux, p.tauxChalet, D.chaletRenouvellementT), paiement: M(D.chaletP) },
    ...D.prets.map((x) => ({ k: x.id, nom: x.nom, solde: x.solde, taux: pct(x.taux, 2), paiement: M(x.paiement) })),
    { k: 'courtage', nom: noms.courtage, solde: D.courtage, taux: pct(D.courtageTaux, 2), paiement: '—' },
  ].filter((l) => l.solde >= 1)

  const ONGLETS: [Onglet, string][] = [['annee', 'Chaque année'], ['dettes', 'Dettes'], ['vn', 'Valeur nette']]
  return (
    <section className="b-card sim-bloc sim-graphes" aria-labelledby="sim-graphes-t">
      <h2 id="sim-graphes-t" className="b-sr">La projection en graphiques</h2>
      <div className="sim-onglets" role="tablist" aria-label="Graphique affiché">
        {ONGLETS.map(([o, l]) => (
          <button key={o} type="button" role="tab" id={`sim-onglet-${o}`} aria-selected={onglet === o} aria-controls="sim-graphe" onClick={() => setOnglet(o)}>{l}</button>
        ))}
      </div>
      <div id="sim-graphe" role="tabpanel" aria-labelledby={`sim-onglet-${onglet}`}>
        {onglet === 'annee' && (
          <>
            <h3 className="titre-section sim-titre">{titreSurplus}</h3>
            <p className="note b-muted">Revenus nets moins dépenses de vie, épargne et paiements de dettes. Un déficit est payé par la marge ; un surplus va {p.surplus === 'dettes' ? 'aux dettes' : 'aux placements'}. Le trait gris est « {refNom} ».</p>
            <SurplusParAn barres={barres} refNom={refNom} reperes={rep} domaine={domaine} libelle="Surplus ou déficit de chaque année" />
          </>
        )}
        {onglet === 'dettes' && (
          <>
            <h3 className="titre-section sim-titre">{titreDettes}</h3>
            <p className="note b-muted">Chaque dette a sa bande, du solde d’aujourd’hui à son remboursement. Le pointillé gris est le total si « {refNom} » ; la zone claire, ce que changerait un taux 1 point plus bas ou plus haut sur les dettes à taux variable, la marge comprise.</p>
            <AiresEmpilees
              xs={xs}
              titres={titres}
              bandes={bandesDettes}
              totalNom="Total des dettes"
              lignes={[{ nom: `Total si « ${refNom} »`, couleur: 'var(--data-ref)', pointille: true, valeurs: serie(refS, (y) => y.totalDettes) }]}
              fourchette={{ nom: 'Taux ±1 point', bas: serie(variantes.bas, (y) => y.totalDettes), haut: serie(variantes.haut, (y) => y.totalDettes) }}
              reperes={rep}
              domaine={domaine}
              libelle="Dettes compte par compte, chaque année"
            />
            {S.vente && (
              <p className="note sim-encart">
                Vente du chalet en juillet {S.vente.an} : prix {kd(S.vente.prix)}, frais {kd(S.vente.frais)}, hypothèque remboursée {kd(S.vente.hyp)}{S.vente.penal > 1 ? `, pénalité ${kd(S.vente.penal)}` : ''}, impôt sur le gain {kd(S.vente.impot)}. Reste {kd(S.vente.net)}, {p.venteDest === 'dettes' ? 'envoyé sur les dettes' : 'placé'}.
              </p>
            )}
            {S.limite != null && (
              <p className="err-msg" role="note">En {quand(S, S.limite)}, la marge et les hypothèques du duplex dépasseraient 80 % de sa valeur, la limite habituelle d’un Tout-En-Un : la banque pourrait refuser d’avancer plus.</p>
            )}
            <Comparatif
              titre="Les dettes, une par une"
              colonnes={['Solde aujourd’hui', 'Taux', 'Paiement par mois', 'Payée en', `Si « ${refNom} »`]}
              lignes={lignesDettes.map((l) => ({ libelle: l.nom, valeurs: [M(l.solde), l.taux, l.paiement, paye(S, l.k), paye(refS, l.k)] }))}
            />
          </>
        )}
        {onglet === 'vn' && (
          <>
            <h3 className="titre-section sim-titre">{vnRet != null ? `Valeur nette de ${kd(vnRet)} à la retraite de ${base.h.nom}` : 'Avoirs et valeur nette'}</h3>
            <p className="note b-muted">Immobilier et placements, moins les dettes. La zone claire autour de la valeur nette va d’un rendement de {nf(1).format(Math.max(0, p.rend - 2))}{NB}% à {nf(1).format(p.rend + 2)}{NB}% par an.</p>
            <AiresEmpilees
              xs={xs}
              titres={titres}
              bandes={bandesAvoirs}
              totalNom="Total des avoirs"
              lignes={[
                { nom: 'Valeur nette', couleur: 'var(--data)', valeurs: serie(S, (y) => y.valeurNette) },
                { nom: 'Dettes', couleur: 'var(--ink-muted)', pointille: true, valeurs: serie(S, (y) => y.totalDettes) },
              ]}
              fourchette={{ nom: 'Valeur nette, rendement ±2 points', bas: serie(rendBas, (y) => y.valeurNette), haut: serie(rendHaut, (y) => y.valeurNette), devant: true }}
              reperes={rep}
              domaine={domaine}
              libelle="Avoirs, dettes et valeur nette chaque année"
            />
          </>
        )}
      </div>
      <div className="sim-graphes-pied">
        <span className="note b-muted">{unite === 'auj' ? 'En dollars d’aujourd’hui (inflation retirée).' : 'En dollars de chaque année, comme vos relevés le seront.'}</span>
        <div className="b-seg sim-seg" role="group" aria-label="Unité des montants">
          <button type="button" aria-pressed={unite === 'annee'} onClick={() => setUnite('annee')}>Dollars de chaque année</button>
          <button type="button" aria-pressed={unite === 'auj'} onClick={() => setUnite('auj')}>D’aujourd’hui</button>
        </div>
      </div>
      <DouVient titre="Les chiffres, année par année">
        <Comparatif
          colonnes={['Revenus nets', 'Dépenses de vie', 'Paiements de dettes', 'Surplus', 'Dettes', 'Placements', 'Valeur nette']}
          lignes={S.years.map((y) => {
            const f = defl(y.an + 0.5)
            return {
              libelle: `${y.an}${y.ageH ? ` · ${base.h.nom} ${y.ageH} ans` : ''}${y.ev.length ? ` · ${y.ev.join(', ')}` : ''}`,
              valeurs: [K(y.revenus / f), K(y.vie / f), K(y.dette / f), K(y.ecart / f), K(y.totalDettes / f), K((y.enreg + y.libres) / f), K(y.valeurNette / f)],
            }
          })}
        />
      </DouVient>
    </section>
  )
}
