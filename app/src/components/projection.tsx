'use client'
// Les trois graphiques de projection du simulateur, repris de l'artefact du 29 nov. et mis dans le système de Boussole :
// le surplus ou le déficit de chaque année, les dettes compte par compte (avec leur tableau) et les avoirs avec la
// valeur nette. Chaque titre dit le message ; la fourchette montre ce que change un taux ou un rendement différent.
import { useMemo, useState } from 'react'
import { lancer, type Base, type Resultat } from '@/lib/simulateur/moteur'
import type { Leviers } from '@/lib/simulateur/scenarios'
import { AiresEmpilees, SurplusParAn, kd, type BandeEmpilee, type Repere } from '@/components/graphes-projection'

const NB = ' '
const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juill.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']
const nf = (d: number) => new Intl.NumberFormat('fr-CA', { minimumFractionDigits: d, maximumFractionDigits: d })
const M = (v: number) => `${v < 0 ? '−' : ''}${nf(0).format(Math.abs(Math.round(v))).replace(/[   ]/g, NB)}${NB}$`
const pct = (v: number) => `${nf(2).format(v).replace(/[   ]/g, NB)}${NB}%`

type Dollars = 'annee' | 'auj'

/** Un instant du calendrier du moteur (t) en années : 2039,5 = début juillet 2039. */
const enAns = (S: Resultat, t: number) => S.cal.yrOf(t) + (S.cal.moOf(t) - 1) / 12
const quand = (S: Resultat, t: number | null | undefined) => (t == null ? `après ${S.cal.yrOf(S.cal.T)}` : `${MOIS[S.cal.moOf(t) - 1]} ${S.cal.yrOf(t)}`)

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
  // Fourchettes : taux après le terme 1 point plus bas ou plus haut (dettes) ; rendement 2 points plus bas ou plus haut
  // (valeur nette), comme le veut le système de Boussole pour toute projection.
  const tauxBas = useMemo(() => lancer(base, { ...p, tauxApres: Math.max(0, p.tauxApres - 1), tauxChalet: Math.max(0, p.tauxChalet - 1) }).S, [base, p])
  const tauxHaut = useMemo(() => lancer(base, { ...p, tauxApres: p.tauxApres + 1, tauxChalet: p.tauxChalet + 1 }).S, [base, p])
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

  // Dettes, compte par compte : une teinte de `data` par dette, de la plus foncée (la marge) à la plus claire.
  const cles = ['marge', 'duplex', 'chalet', ...base.dettes.prets.map((x) => x.id), 'courtage']
  const noms: Record<string, string> = { marge: 'Marge de crédit', duplex: 'Hypothèques du duplex', chalet: 'Hypothèque du chalet', courtage: 'Compte sur marge', ...nomsPrets }
  const opacites = [1, 0.66, 0.44, 0.3, 0.22, 0.2, 0.2, 0.2]
  const bandesDettes: BandeEmpilee[] = cles
    .filter((k) => [S.init, ...S.years].some((y) => (y.dettes[k] ?? 0) >= 1))
    .map((k, i) => ({ nom: noms[k] ?? k, couleur: 'var(--data)', opacite: opacites[Math.min(i, opacites.length - 1)], valeurs: serie(S, (y) => y.dettes[k] ?? 0) }))
  const finS = S.libre
  const finRef = refS.libre
  const titreDettes = S.atRet && S.atRet.dettes > 1
    ? `Il resterait ${kd(S.atRet.dettes)} de dettes à la retraite de ${base.h.nom}${refS.atRet ? `, contre ${kd(refS.atRet.dettes)} si « ${refNom} »` : ''}`
    : `Sans dette en ${quand(S, finS)}${finRef != null && finS != null && finRef > finS ? `, ${Math.round((finRef - finS) / 12)} ans plus tôt que « ${refNom} »` : finRef == null ? `, alors que « ${refNom} » en laisse en ${S.cal.yrOf(S.cal.T)}` : ''}`

  // Avoirs : en gris, la valeur nette en couleur d'accent avec sa fourchette.
  const bandesAvoirs: BandeEmpilee[] = [
    { nom: 'Immobilier', couleur: 'var(--data-ref)', opacite: 0.55, valeurs: serie(S, (y) => y.immo) },
    { nom: 'CRI et REER', couleur: 'var(--data-ref)', opacite: 0.35, valeurs: serie(S, (y) => y.enreg) },
    { nom: 'Placements libres', couleur: 'var(--data-ref)', opacite: 0.2, valeurs: serie(S, (y) => y.libres) },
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

  // Tableau des dettes.
  const D = base.dettes
  const paye = (R: Resultat, k: string) => {
    if (k === 'chalet' && R.vente && R.fins.chalet != null && R.cal.yrOf(R.fins.chalet) === R.vente.an) return `vente, juill. ${R.vente.an}`
    if (R.p.pretsParMarge.includes(k)) return 'par la marge'
    if (k === 'marge' && R.p.fusion) return 'fusionnée'
    return quand(R, R.fins[k])
  }
  const lignesDettes = [
    { k: 'marge', nom: noms.marge, solde: D.marge, taux: pct(p.tauxMarge), paiement: 'intérêts seulement' },
    { k: 'duplex', nom: noms.duplex, solde: D.teu, taux: pct(D.teuTaux), paiement: M(D.teuP) },
    { k: 'chalet', nom: noms.chalet, solde: D.chalet, taux: pct(D.chaletTaux), paiement: M(D.chaletP) },
    ...D.prets.map((x) => ({ k: x.id, nom: x.nom, solde: x.solde, taux: pct(x.taux), paiement: M(x.paiement) })),
    { k: 'courtage', nom: noms.courtage, solde: D.courtage, taux: pct(D.courtageTaux), paiement: '—' },
  ].filter((l) => l.solde >= 1)

  return (
    <>
      <div className="b-proj-tete" style={{ marginBottom: 12 }}>
        <p className="note b-muted" style={{ margin: 0, maxWidth: '60ch' }}>Les montants des graphiques sont {unite === 'auj' ? 'en dollars d’aujourd’hui (inflation retirée)' : 'en dollars de chaque année, comme vos relevés le seront'}.</p>
        <div className="b-seg" role="group" aria-label="Unité des montants">
          <button type="button" aria-pressed={unite === 'annee'} onClick={() => setUnite('annee')}>Dollars de chaque année</button>
          <button type="button" aria-pressed={unite === 'auj'} onClick={() => setUnite('auj')}>D’aujourd’hui</button>
        </div>
      </div>

      <section className="b-card" style={{ marginBottom: 16 }}>
        <h2 className="titre-section" style={{ marginTop: 0 }}>{titreSurplus}</h2>
        <p className="note b-muted">Surplus ou déficit de chaque année : revenus nets moins dépenses de vie, épargne et paiements de dettes. Un déficit est payé par la marge ; un surplus va {p.surplus === 'dettes' ? 'aux dettes' : 'aux placements'}. Le trait gris est « {refNom} ».</p>
        <SurplusParAn barres={barres} refNom={refNom} reperes={rep} domaine={domaine} libelle="Surplus ou déficit de chaque année" />
      </section>

      <section className="b-card" style={{ marginBottom: 16 }}>
        <h2 className="titre-section" style={{ marginTop: 0 }}>{titreDettes}</h2>
        <p className="note b-muted">Chaque dette a sa bande, du solde d’aujourd’hui à son remboursement. Le pointillé gris est le total si « {refNom} » ; la zone claire, ce que changerait un taux 1 point plus bas ou plus haut après chaque terme.</p>
        <AiresEmpilees
          xs={xs}
          titres={titres}
          bandes={bandesDettes}
          totalNom="Total des dettes"
          lignes={[{ nom: `Total si « ${refNom} »`, couleur: 'var(--data-ref)', pointille: true, valeurs: serie(refS, (y) => y.totalDettes) }]}
          fourchette={{ nom: 'Taux ±1 point après le terme', bas: serie(tauxBas, (y) => y.totalDettes), haut: serie(tauxHaut, (y) => y.totalDettes) }}
          reperes={rep}
          domaine={domaine}
          libelle="Dettes compte par compte, chaque année"
        />
        {S.vente && (
          <p className="note" style={{ background: 'var(--surface-sunk)', borderRadius: 'var(--r-md)', padding: '8px 12px' }}>
            Vente du chalet en juillet {S.vente.an} : prix {kd(S.vente.prix)}, frais {kd(S.vente.frais)}, hypothèque remboursée {kd(S.vente.hyp)}{S.vente.penal > 1 ? `, pénalité ${kd(S.vente.penal)}` : ''}, impôt sur le gain {kd(S.vente.impot)}. Reste {kd(S.vente.net)}, {p.venteDest === 'dettes' ? 'envoyé sur les dettes' : 'placé'}.
          </p>
        )}
        {S.limite != null && (
          <p className="err-msg" role="note">En {quand(S, S.limite)}, la marge et les hypothèques du duplex dépasseraient 80 % de sa valeur, la limite habituelle d’un Tout-En-Un : la banque pourrait refuser d’avancer plus.</p>
        )}
        <div className="b-table" style={{ marginTop: 12 }}>
          <table>
            <thead><tr><th>Dette</th><th className="n">Solde aujourd’hui</th><th className="n">Taux</th><th className="n">Paiement par mois</th><th className="n">Payée en</th><th className="n">Si « {refNom} »</th></tr></thead>
            <tbody>
              {lignesDettes.map((l) => (
                <tr key={l.k}><td>{l.nom}</td><td className="n">{M(l.solde)}</td><td className="n">{l.taux}</td><td className="n">{l.paiement}</td><td className="n">{paye(S, l.k)}</td><td className="n b-muted">{paye(refS, l.k)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="b-card" style={{ marginBottom: 16 }}>
        <h2 className="titre-section" style={{ marginTop: 0 }}>{vnRet != null ? `Valeur nette de ${kd(vnRet)} à la retraite de ${base.h.nom}` : 'Avoirs et valeur nette'}</h2>
        <p className="note b-muted">Immobilier et placements, moins les dettes. Le REEE n’est pas compté : il est réservé aux études. La zone claire autour de la valeur nette va d’un rendement de {nf(1).format(Math.max(0, p.rend - 2))}{NB}% à {nf(1).format(p.rend + 2)}{NB}% par an.</p>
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
      </section>
    </>
  )
}
