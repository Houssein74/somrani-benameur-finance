'use client'
// Le simulateur en direct : le moteur du 29 nov. tourne dans le navigateur, sur la base tirée de vos relevés.
// Les leviers sont groupés par thème ; un scénario se compare à un autre (courbe pointillée et tableau côte à côte).
import { useMemo, useState, type ReactNode } from 'react'
import { calendrier, lancer, pourMoteur, type Base, type Params, type Resultat } from '@/lib/simulateur/moteur'
import { Courbes } from '@/components/graphes'

import type { Leviers, Scenario } from '@/lib/simulateur/scenarios'

const NB = ' '
const nf = (d: number) => new Intl.NumberFormat('fr-CA', { minimumFractionDigits: d, maximumFractionDigits: d })
const esp = (s: string) => s.replace(/[   ]/g, NB)
export const M = (v: number) => !Number.isFinite(v) ? '—' : `${v < 0 ? '−' : ''}${esp(nf(0).format(Math.abs(Math.round(v))))}${NB}$`
export const K = (v: number) => {
  const a = Math.abs(v)
  const s = v < 0 ? '−' : ''
  if (a >= 999_500) return `${s}${esp(nf(2).format(a / 1e6))}${NB}M$`
  if (a >= 1_000) return `${s}${esp(nf(0).format(a / 1e3))}${NB}k$`
  return M(v)
}
export const pct = (v: number, d = 1) => `${esp(nf(d).format(v))}${NB}%`
const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juill.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']

export { lancer, pourMoteur }

export type Ctl =
  | { cle: string; type: 'range'; label: string; min: number; max: number; pas: number; f: (v: number) => string; note?: string }
  | { cle: string; type: 'seg'; label: string; choix: [unknown, string][] }
  | { cle: string; type: 'check'; label: string; note?: string }
  | { cle: string; type: 'num'; label: string; note?: string }

const lire = (p: Leviers, cle: string): unknown => cle.split('.').reduce<unknown>((o, x) => (o as Record<string, unknown>)?.[x], p)
function ecrire(p: Leviers, cle: string, v: unknown): Leviers {
  const n = structuredClone(p) as unknown as Record<string, unknown>
  const a = cle.split('.')
  let o = n
  while (a.length > 1) o = o[a.shift()!] as Record<string, unknown>
  o[a[0]] = v
  return n as unknown as Leviers
}

function groupes(base: Base, ref: Leviers): [string, Ctl[]][] {
  const cal = calendrier(base)
  const an0 = cal.anDebut
  const anH = cal.anNaissanceH
  const arrondi = (v: number, pas: number) => Math.max(pas, Math.ceil(v / pas) * pas)
  const budget: Ctl[] = base.depenses
    .filter((d) => d.base > 0 || d.cible > 0)
    .sort((a, b) => b.base - a.base)
    .slice(0, 8)
    .map((d) => {
      const haut = arrondi(Math.max(d.base, d.cible) * 1.5, 1000)
      return { cle: `cibles.${d.id}`, type: 'range', label: d.label, min: 0, max: haut, pas: haut > 20000 ? 500 : 100, f: (v: number) => `${M(v / 12)}/mois · ${K(v)}/an`, note: d.note ?? `12 derniers mois : ${K(d.base)}` }
    })
  const prix = ref.chaletPrix || 100_000
  return [
    [
      'Budget',
      [
        ...budget,
        { cle: 'autresEco', type: 'range', label: 'Autres économies', min: 0, max: 3000, pas: 100, f: (v) => `${M(v)}/mois` },
        { cle: 'boni', type: 'range', label: 'Boni (100 % = le dernier reçu)', min: 0, max: 150, pas: 10, f: (v) => `${v} %`, note: base.revenus.boni ? `Dernier boni : ${M(base.revenus.boni)} net` : 'Aucun boni repéré dans les relevés' },
        { cle: 'sansBoni', type: 'check', label: 'Vivre sans le boni : il va entier aux dettes', note: 'Le budget du mois se fait sur le salaire seul.' },
        { cle: 'reeeStop', type: 'check', label: `Arrêter les cotisations REEE en ${an0 + 1}` },
        { cle: 'surplus', type: 'seg', label: 'Un surplus va', choix: [['dettes', 'aux dettes'], ['placer', 'aux placements']] },
      ],
    ],
    [
      'Chalet',
      [
        { cle: 'chaletVendu', type: 'seg', label: 'Le chalet', choix: [[false, 'On le garde'], [true, 'On le vend']] },
        { cle: 'venteAn', type: 'range', label: 'Année de vente (juillet)', min: an0 + 1, max: an0 + 14, pas: 1, f: (v) => String(v) },
        { cle: 'chaletPrix', type: 'range', label: 'Prix de vente', min: arrondi(prix * 0.6, 10000), max: arrondi(prix * 1.4, 10000), pas: 10000, f: K },
        { cle: 'venteFrais', type: 'range', label: 'Frais de vente', min: 3, max: 7, pas: 0.5, f: (v) => pct(v) },
        { cle: 'venteDest', type: 'seg', label: 'Argent de la vente', choix: [['dettes', 'aux dettes'], ['placer', 'placé']] },
        { cle: 'chaletFrais', type: 'num', label: 'Frais du chalet évités ($/an)', note: 'Vient de la liste des frais du chalet (Analyses › Chalet).' },
        { cle: 'chaletCout', type: 'num', label: 'Coût fiscal du chalet ($)', note: 'Achat et rénovations : sert à l’impôt sur le gain.' },
      ],
    ],
    [
      'Dettes',
      [
        ...base.dettes.prets.map((x): Ctl => ({ cle: `pret:${x.id}`, type: 'check', label: `Rembourser « ${x.nom} » (${pct(x.taux, 2)}) avec la marge` })),
        { cle: 'fusion', type: 'check', label: 'Fusionner la marge dans l’hypothèque du duplex' },
        { cle: 'fusAm', type: 'range', label: 'Amortissement de la fusion', min: 10, max: 30, pas: 1, f: (v) => `${v} ans` },
        { cle: 'tauxMarge', type: 'range', label: 'Taux de la marge', min: 2, max: 9, pas: 0.05, f: (v) => pct(v, 2) },
        { cle: 'tauxChalet', type: 'range', label: 'Hypothèque du chalet au renouvellement (taux variable)', min: 2, max: 8, pas: 0.05, f: (v) => pct(v, 2) },
        ...(base.dettes.courtage > 0 ? [{ cle: 'bncdVente', type: 'check', label: `Vendre des titres pour fermer la marge du compte de courtage (${K(base.dettes.courtage)})` } as Ctl] : []),
      ],
    ],
    [
      'Renouvellement',
      [
        { cle: 'tauxTeu', type: 'range', label: 'Taux du nouveau terme (duplex)', min: 2, max: 7, pas: 0.05, f: (v) => pct(v, 2) },
        { cle: 'renDuree', type: 'seg', label: 'Durée', choix: [[1, '1 an'], [2, '2 ans'], [3, '3 ans'], [5, '5 ans']] },
        { cle: 'renType', type: 'seg', label: 'Type', choix: [['fixe', 'Fixe'], ['variable', 'Variable']] },
        { cle: 'tauxApres', type: 'range', label: 'Taux supposé après le terme', min: 2, max: 8, pas: 0.05, f: (v) => pct(v, 2) },
      ],
    ],
    [
      'Croissance',
      [
        { cle: 'croiss', type: 'range', label: 'Hausse des salaires', min: 0, max: 4, pas: 0.5, f: (v) => `${pct(v)}/an` },
        { cle: 'infl', type: 'range', label: 'Inflation', min: 1, max: 4, pas: 0.1, f: (v) => `${pct(v)}/an` },
        { cle: 'loyerH', type: 'range', label: 'Hausse du loyer du duplex', min: 0, max: 5, pas: 0.5, f: (v) => `${pct(v)}/an` },
        { cle: 'immo', type: 'range', label: 'Hausse de l’immobilier', min: 0, max: 5, pas: 0.5, f: (v) => `${pct(v)}/an` },
        { cle: 'rend', type: 'range', label: 'Rendement des placements', min: 2, max: 10, pas: 0.5, f: (v) => `${pct(v)}/an` },
      ],
    ],
    [
      'Retraite',
      [
        { cle: 'hAge', type: 'range', label: `Âge de retraite de ${base.h.nom}`, min: 55, max: 65, pas: 1, f: (v) => `${v} ans (${anH + v})` },
        { cle: 'hRed', type: 'range', label: 'Réduction de sa rente par année avant 65 ans', min: 0, max: 6, pas: 0.5, f: (v) => pct(v) },
        { cle: 'hRrqAge', type: 'range', label: 'Sa RRQ à', min: 60, max: 70, pas: 1, f: (v) => `${v} ans` },
        { cle: 'dDep', type: 'range', label: `Départ de ${base.d.nom}`, min: an0 + 1, max: an0 + 16, pas: 1, f: (v) => String(v) },
        { cle: 'd65', type: 'num', label: `Année des 65 ans de ${base.d.nom}` },
        { cle: 'dRrqAge', type: 'range', label: 'Sa RRQ à', min: 60, max: 70, pas: 1, f: (v) => `${v} ans` },
        { cle: 'impot', type: 'range', label: 'Impôt moyen à la retraite', min: 15, max: 40, pas: 1, f: (v) => `${v} %` },
        { cle: 'retDep', type: 'range', label: 'Dépenses une fois retraités', min: 50, max: 100, pas: 5, f: (v) => `${v} % d’aujourd’hui` },
        { cle: 'frv', type: 'range', label: 'Retrait annuel des CRI et REER', min: 2, max: 10, pas: 0.5, f: (v) => `${pct(v)}/an` },
      ],
    ],
    [
      'Rentes, en dollars d’aujourd’hui',
      [
        { cle: 'bn65', type: 'num', label: `Rente d’employeur de ${base.h.nom} à 65 ans` },
        { cle: 'hecOv', type: 'num', label: `Rente de ${base.d.nom} après 65 ans (0 = son relevé)` },
        { cle: 'rrqH', type: 'num', label: `RRQ de ${base.h.nom} à 65 ans` },
        { cle: 'psvH', type: 'num', label: `PSV de ${base.h.nom}` },
        { cle: 'dRrq', type: 'num', label: `RRQ de ${base.d.nom} à 65 ans` },
        { cle: 'dPsv', type: 'num', label: `PSV de ${base.d.nom}` },
      ],
    ],
    [
      'Grand achat',
      [
        { cle: 'achatAn', type: 'num', label: 'Année (0 = aucun)', note: 'Un appartement, par exemple : payé comptant, emprunté sur la marge s’il manque.' },
        { cle: 'achatMontant', type: 'num', label: 'Montant, en dollars d’aujourd’hui' },
      ],
    ],
  ]
}

function valeur(p: Leviers, c: Ctl): unknown {
  if (c.cle.startsWith('pret:')) return p.pretsParMarge.includes(c.cle.slice(5))
  return lire(p, c.cle)
}
function changer(p: Leviers, c: Ctl, v: unknown): Leviers {
  if (c.cle.startsWith('pret:')) {
    const id = c.cle.slice(5)
    return { ...p, pretsParMarge: v ? [...p.pretsParMarge.filter((x) => x !== id), id] : p.pretsParMarge.filter((x) => x !== id) }
  }
  return ecrire(p, c.cle, v)
}

export function Levier({ c, p, depart, onChange }: { c: Ctl; p: Leviers; depart: Leviers; onChange: (v: unknown) => void }) {
  const v = valeur(p, c)
  const r = valeur(depart, c)
  if (c.type === 'range') {
    const n = Number(v)
    const pos = ((n - c.min) / (c.max - c.min)) * 100
    const posRef = ((Number(r) - c.min) / (c.max - c.min)) * 100
    return (
      <label className="b-lever">
        <span className="b-row">
          <span>{c.label}</span>
          <span className="b-val">{c.f(n)}</span>
        </span>
        <span className="b-range" style={{ ['--p' as string]: `${Math.max(0, Math.min(100, pos))}%` }}>
          {Number(r) !== n && posRef >= 0 && posRef <= 100 && <span className="b-tick" style={{ left: `${posRef}%` }} aria-hidden />}
          <input type="range" min={c.min} max={c.max} step={c.pas} value={n} onChange={(e) => onChange(Number(e.target.value))} />
        </span>
        {c.note && <span className="b-ref">{c.note}</span>}
      </label>
    )
  }
  if (c.type === 'seg')
    return (
      <div className="b-lever">
        <span>{c.label}</span>
        <span className="b-seg" role="group" aria-label={c.label}>
          {c.choix.map(([val, l]) => (
            <button key={l} type="button" aria-pressed={v === val} onClick={() => onChange(val)}>{l}</button>
          ))}
        </span>
      </div>
    )
  if (c.type === 'check')
    return (
      <label className="b-lever" style={{ gridTemplateColumns: 'auto 1fr', alignItems: 'center' }}>
        <input type="checkbox" checked={Boolean(v)} onChange={(e) => onChange(e.target.checked)} style={{ width: 20, height: 20, accentColor: 'var(--ink)' }} />
        <span>{c.label}{c.note && <span className="b-ref" style={{ display: 'block' }}>{c.note}</span>}</span>
      </label>
    )
  return (
    <label className="b-lever">
      <span>{c.label}</span>
      <input className="inp" inputMode="decimal" defaultValue={String(v ?? '')} key={String(v)} onBlur={(e) => { const x = Number(e.target.value.replace(/\s/g, '').replace(',', '.')); if (Number.isFinite(x)) onChange(x) }} />
      {c.note && <span className="b-ref">{c.note}</span>}
    </label>
  )
}

export const quand = (S: Resultat, t: number | null) => (t == null ? `après ${S.cal.yrOf(S.cal.T)}` : `${MOIS[S.cal.moOf(t) - 1]} ${S.cal.yrOf(t)}`)

export function Kpi({ titre, valeur, note, ton }: { titre: string; valeur: ReactNode; note?: ReactNode; ton?: 'bon' | 'mauvais' }) {
  return (
    <div className="b-card kpi">
      <span className="note b-muted">{titre}</span>
      <b className="b-num" style={ton ? { color: ton === 'bon' ? 'var(--good)' : 'var(--problem)' } : undefined}>{valeur}</b>
      {note && <span className="note b-muted">{note}</span>}
    </div>
  )
}

export function Simulateur({ base, scenarios, initial, enregistrer }: { base: Base; scenarios: Scenario[]; initial: Leviers; enregistrer?: (f: FormData) => void }) {
  const [p, setP] = useState<Leviers>(initial)
  const [cmp, setCmp] = useState(scenarios.find((s) => s.id === 'rien')?.id ?? scenarios[0]?.id)
  const [ouvert, setOuvert] = useState('Budget')
  const ref = scenarios.find((s) => s.id === cmp) ?? scenarios[0]
  const a = useMemo(() => lancer(base, p), [base, p])
  const b = useMemo(() => lancer(base, ref.p), [base, ref])
  const gs = useMemo(() => groupes(base, initial), [base, initial])
  const { S, k } = a
  const ans = [S.cal.anDebut - 1, ...S.years.map((y) => y.an)]
  const serie = (x: Resultat, f: (y: Resultat['years'][number]) => number, f0: number) => [f0, ...x.years.map(f)]
  const avertissements = [
    p.rend > 7 && `Un rendement de ${pct(p.rend)} par an pendant des décennies est optimiste ; 5 % est une hypothèse prudente pour un portefeuille diversifié.`,
    p.frv > 7 && `Retirer ${pct(p.frv)} par an : le retrait maximal d’un FRV tourne autour de 6 à 7 % par an entre 60 et 65 ans (il dépend de l’âge et d’un taux publié chaque année). Au-delà, la projection est trop optimiste.`,
  ].filter(Boolean) as string[]
  const lignesCmp: [string, number, number, (v: number) => string, (d: number) => boolean][] = [
    [`Budget ${k.anPlein}, par mois`, k.budgetAn1, b.k.budgetAn1, M, (d) => d > 0],
    [`Dette à la retraite de ${base.h.nom}`, k.detteRetraite, b.k.detteRetraite, K, (d) => d < 0],
    ['… en dollars d’aujourd’hui', k.detteRetraiteAuj, b.k.detteRetraiteAuj, K, (d) => d < 0],
    ['Valeur nette à sa retraite ($ d’auj.)', k.vnRetraite, b.k.vnRetraite, K, (d) => d > 0],
    ['Revenus nets de retraite, par mois ($ d’auj.)', k.revRetraite, b.k.revRetraite, M, (d) => d > 0],
    ['Intérêts payés d’ici sa retraite', k.interetsRetraite, b.k.interetsRetraite, K, (d) => d < 0],
  ]
  return (
    <>
      <div className="b-scenarios" role="tablist" aria-label="Scénarios">
        {scenarios.map((s) => (
          <button key={s.id} type="button" className="b-chip" aria-pressed={JSON.stringify(s.p) === JSON.stringify(p)} onClick={() => setP(structuredClone(s.p))}>{s.nom}</button>
        ))}
      </div>
      <div className="b-sim">
        <aside className="b-card b-sim-leviers" aria-label="Leviers">
          {gs.map(([g, ctls]) => (
            <details key={g} open={ouvert === g} onToggle={(e) => (e.currentTarget as HTMLDetailsElement).open && setOuvert(g)}>
              <summary className="titre-section">{g}</summary>
              {ctls.map((c) => <Levier key={c.cle} c={c} p={p} depart={initial} onChange={(v) => setP((x) => changer(x, c, v))} />)}
            </details>
          ))}
          <button type="button" className="b-btn b-btn--quiet" style={{ marginTop: 8 }} onClick={() => setP(structuredClone(initial))}>Revenir aux valeurs de départ</button>
        </aside>
        <div>
          {avertissements.map((t) => <p key={t} className="err-msg" role="note">{t}</p>)}
          <div className="kpis">
            <Kpi titre={`Budget ${k.anPlein}, par mois`} valeur={M(k.budgetAn1)} note={k.budgetAn1 < 0 ? 'déficit payé par la marge' : p.surplus === 'dettes' ? 'surplus aux dettes' : 'surplus placé'} ton={k.budgetAn1 < 0 ? 'mauvais' : 'bon'} />
            <Kpi titre={`Dette à la retraite de ${base.h.nom}`} valeur={K(k.detteRetraite)} note={`${quand(S, k.tRetraite)} · ${K(k.detteRetraiteAuj)} d’aujourd’hui`} ton={k.detteRetraite > 1 ? 'mauvais' : 'bon'} />
            <Kpi titre="Libre de toute dette" valeur={quand(S, k.libre)} note={k.libre != null ? `${base.h.nom} aura ${S.cal.yrOf(k.libre) - S.cal.anNaissanceH} ans` : undefined} />
            <Kpi titre="Valeur nette à sa retraite" valeur={K(k.vnRetraite)} note="dollars d’aujourd’hui" />
            <Kpi titre={`Retraite, ${k.anRetraite} : revenus nets par mois`} valeur={M(k.revRetraite)} note={`contre ${M(k.depRetraite)} à payer : ${M(k.depVieRetraite)} de dépenses de vie (${p.retDep} % d’aujourd’hui) et ${M(k.depRetraite - k.depVieRetraite)} de dettes${k.revRetraite < k.depRetraite ? ` ; il manque ${M(k.depRetraite - k.revRetraite)}, pris dans les placements, puis la marge` : ''}`} ton={k.revRetraite >= k.depRetraite ? 'bon' : 'mauvais'} />
            {p.achatMontant > 0 && <Kpi titre={p.achatAn ? `Achat en ${p.achatAn}` : `Achat de ${K(p.achatMontant)} comptant`} valeur={p.achatAn ? (S.achat && S.achat.emprunt > 1 ? `emprunt ${K(S.achat.emprunt)}` : 'comptant') : k.cash ? `possible dès ${k.cash}` : 'pas avant la fin'} note="en dollars d’aujourd’hui" />}
          </div>
          <section className="b-card" style={{ marginBottom: 16 }}>
            <h2 className="titre-section">Dette totale : ce scénario contre « {ref.nom} »</h2>
            <Courbes
              etiquettes={ans.map(String)}
              series={[
                { nom: 'Ce scénario', couleur: 'var(--data)', valeurs: serie(S, (y) => y.totalDettes * 100, S.init.totalDettes * 100) },
                { nom: ref.nom, couleur: 'var(--data-ref)', valeurs: serie(b.S, (y) => y.totalDettes * 100, b.S.init.totalDettes * 100), pointille: true },
              ]}
              libelle="Dette totale chaque année"
            />
            {S.vente && (
              <p className="note b-muted">
                Vente du chalet en juillet {S.vente.an} : prix {K(S.vente.prix)}, frais {K(S.vente.frais)}, hypothèque remboursée {K(S.vente.hyp)}, pénalité {K(S.vente.penal)}, impôt sur le gain {K(S.vente.impot)}. Reste {K(S.vente.net)}, {p.venteDest === 'dettes' ? 'envoyé sur les dettes' : 'placé'}.
              </p>
            )}
          </section>
          <section className="b-card" style={{ marginBottom: 16 }}>
            <h2 className="titre-section">Côte à côte</h2>
            <label className="note">
              Comparer avec{' '}
              <select className="inp" value={cmp} onChange={(e) => setCmp(e.target.value)} style={{ width: 'auto', display: 'inline-block' }}>
                {scenarios.map((s) => <option key={s.id} value={s.id}>{s.nom}</option>)}
              </select>
            </label>
            <div className="b-table" style={{ marginTop: 8 }}>
              <table>
                <thead><tr><th /><th className="n">Affiché</th><th className="n">{ref.nom}</th><th className="n">Écart</th></tr></thead>
                <tbody>
                  {lignesCmp.map(([l, x, y, f, mieux]) => {
                    const d = x - y
                    return <tr key={l}><td>{l}</td><td className="n">{f(x)}</td><td className="n">{f(y)}</td><td className="n" style={{ color: Math.abs(d) < 1 ? undefined : mieux(d) ? 'var(--good)' : 'var(--problem)' }}>{Math.abs(d) < 1 ? '—' : `${d > 0 ? '+' : ''}${f(d)}`}</td></tr>
                  })}
                  <tr><td>Libre de toute dette</td><td className="n">{quand(S, k.libre)}</td><td className="n">{quand(b.S, b.k.libre)}</td><td /></tr>
                </tbody>
              </table>
            </div>
          </section>
          <section className="b-card" style={{ marginBottom: 16 }}>
            <h2 className="titre-section">Valeur nette et avoirs</h2>
            <Courbes
              etiquettes={ans.map(String)}
              series={[
                { nom: 'Valeur nette', couleur: 'var(--data)', valeurs: serie(S, (y) => y.valeurNette * 100, S.init.valeurNette * 100) },
                { nom: 'Placements', couleur: 'var(--good)', valeurs: serie(S, (y) => (y.enreg + y.libres) * 100, (S.init.enreg + S.init.libres) * 100) },
                { nom: 'Dettes', couleur: 'var(--problem)', valeurs: serie(S, (y) => y.totalDettes * 100, S.init.totalDettes * 100) },
              ]}
              libelle="Valeur nette, placements et dettes chaque année"
            />
          </section>
          {enregistrer && (
            <form action={enregistrer} className="b-form-ligne b-card" style={{ marginBottom: 16 }}>
              <input type="hidden" name="leviers" value={JSON.stringify(p)} />
              <label className="note">
                Garder ce scénario
                <input className="inp" name="nom" required maxLength={60} placeholder="Nom du scénario" style={{ width: 220 }} />
              </label>
              <button className="b-btn b-btn--pri" type="submit">Enregistrer</button>
            </form>
          )}
          <DetailAn base={base} S={S} />
          <details className="b-card" style={{ marginBottom: 16 }}>
            <summary className="titre-section" style={{ cursor: 'pointer' }}>Année par année</summary>
            <div className="b-table">
              <table>
                <thead><tr><th>Année</th><th className="n">Âge</th><th className="n">Revenus nets</th><th className="n">Dépenses de vie</th><th className="n">Paiements de dettes</th><th className="n">Surplus</th><th className="n">Dettes</th><th className="n">Placements</th><th className="n">Valeur nette</th><th>Événements</th></tr></thead>
                <tbody>
                  {S.years.map((y) => (
                    <tr key={y.an}><td>{y.an}</td><td className="n">{y.ageH}</td><td className="n">{K(y.revenus)}</td><td className="n">{K(y.vie)}</td><td className="n">{K(y.dette)}</td><td className="n">{K(y.ecart)}</td><td className="n">{K(y.totalDettes)}</td><td className="n">{K(y.enreg + y.libres)}</td><td className="n">{K(y.valeurNette)}</td><td>{y.ev.join(', ')}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      </div>
    </>
  )
}

const NOMS_REVENUS: Record<string, string> = { bn: 'Paies de la personne 1', mcgill: 'Autre travail de la personne 1', boni: 'Boni', hec: 'Paies de la personne 2', rsu: 'Unités d’actions', chalet: 'Location du chalet', loyer: 'Loyer du duplex', alloc: 'Allocations familiales', impot: 'Remboursements d’impôt', autres: 'Autres revenus' }

/** Le budget de la première année entière, ligne par ligne, à côté des 12 derniers mois : d'où vient le déficit. */
function DetailAn({ base, S }: { base: Base; S: Resultat }) {
  const an = S.cal.yrOf(1)
  const Y = S.years.find((y) => y.an === an)
  if (!Y) return null
  const r = base.revenus as Record<string, number>
  const noms = { ...NOMS_REVENUS, bn: `Paies de ${base.h.nom}`, mcgill: `Autre travail de ${base.h.nom}`, hec: `Paies de ${base.d.nom}` }
  const revenus = Object.keys(noms).filter((k) => (Y.inc[k] ?? 0) > 0.5 || (r[k] ?? 0) > 0.5)
  const nomDette: Record<string, string> = { teu: 'Hypothèques du duplex', fus: 'Marge fusionnée', marge: 'Intérêts de la marge', chalet: 'Hypothèque du chalet', ...Object.fromEntries(base.dettes.prets.map((x) => [x.id, x.nom])) }
  const dettes = Object.entries(Y.pay).filter(([, v]) => v > 0.5)
  const vie12 = base.depenses.reduce((x, d) => x + d.base, 0)
  const L = ({ nom, a, b, fort }: { nom: string; a: number | null; b: number; fort?: boolean }) => (
    <tr style={fort ? { fontWeight: 600 } : undefined}><td>{nom}</td><td className="n">{a == null ? '' : K(a)}</td><td className="n">{K(b)}</td></tr>
  )
  return (
    <details className="b-card" style={{ marginBottom: 16 }}>
      <summary className="titre-section" style={{ cursor: 'pointer' }}>Le budget {an} en détail</summary>
      <p className="note b-muted">La base vient des 12 derniers mois de relevés ; les paies y sont prises au montant des dernières paies ; les gros dépôts uniques (unités d’actions de l’an passé, rappel de salaire) ne sont pas répétés. Les paiements de dettes comptent le capital remboursé.</p>
      <div className="b-table">
        <table>
          <thead><tr><th></th><th className="n">Base, tirée des relevés</th><th className="n">{an}</th></tr></thead>
          <tbody>
            {revenus.map((k) => <L key={k} nom={noms[k as keyof typeof noms]} a={k === 'rsu' ? null : r[k] ?? 0} b={Y.inc[k] ?? 0} />)}
            <L nom="Revenus" a={null} b={Y.revTravail + Y.revLoc + Y.revAutres} fort />
            <L nom="Dépenses de vie" a={-vie12} b={-Y.vie} />
            {Y.reee > 0.5 || base.reee > 0 ? <L nom="Épargne régulière" a={-base.reee} b={-Y.reee} /> : null}
            {dettes.map(([k, v]) => <L key={k} nom={nomDette[k] ?? k} a={null} b={-v} />)}
            <L nom={Y.ecart < 0 ? 'Déficit, payé par la marge' : 'Surplus'} a={null} b={Y.ecart} fort />
          </tbody>
        </table>
      </div>
    </details>
  )
}
