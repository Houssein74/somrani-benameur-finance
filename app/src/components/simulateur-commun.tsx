'use client'
// Briques communes du simulateur et de ses questions : formats, leviers (curseur, choix, case, champ) et la liste
// complète des réglages, rangée par groupes pour le panneau « Tous les réglages ».
import type { ReactNode } from 'react'
import { calendrier, reglesDe, type Base, type Resultat } from '@/lib/simulateur/moteur'
import { FRV_AGE_LIBRE } from '@/lib/simulateur/frv'
import type { Leviers } from '@/lib/simulateur/scenarios'

const NB = ' '
const nf = (d: number) => new Intl.NumberFormat('fr-CA', { minimumFractionDigits: d, maximumFractionDigits: d })
const esp = (s: string) => s.replace(/[   ]/g, NB)
export const M = (v: number) => (!Number.isFinite(v) ? '—' : `${v < 0 ? '−' : ''}${esp(nf(0).format(Math.abs(Math.round(v))))}${NB}$`)
export const K = (v: number) => {
  if (!Number.isFinite(v)) return '—'
  const a = Math.abs(v)
  const s = v < 0 ? '−' : ''
  if (a >= 999_500) return `${s}${esp(nf(2).format(a / 1e6))}${NB}M$`
  if (a >= 1_000) return `${s}${esp(nf(0).format(a / 1e3))}${NB}k$`
  return M(v)
}
export const pct = (v: number, d = 1) => `${esp(nf(d).format(v))}${NB}%`
/** Un montant avec son signe, même positif : « +1 200 $ ». */
export const signe = (v: number, f: (x: number) => string = M) => (v > 0 ? `+${f(v)}` : f(v))
export const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juill.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']

export type Ctl = (
  | { cle: string; type: 'range'; label: string; min: number; max: number; pas: number; f: (v: number) => string; note?: string }
  | { cle: string; type: 'seg'; label: string; choix: [unknown, string][]; note?: string }
  | { cle: string; type: 'check'; label: string; note?: string }
  | { cle: string; type: 'num'; label: string; note?: string }
) & {
  /** Lecture et écriture particulières (un levier qui en résume plusieurs, comme « Dépenses de vie »). */
  lire?: (p: Leviers) => unknown
  ecrire?: (p: Leviers, v: unknown) => Leviers
}

const lireCle = (p: Leviers, cle: string): unknown => cle.split('.').reduce<unknown>((o, x) => (o as Record<string, unknown>)?.[x], p)
function ecrireCle(p: Leviers, cle: string, v: unknown): Leviers {
  const n = structuredClone(p) as unknown as Record<string, unknown>
  const a = cle.split('.')
  let o = n
  while (a.length > 1) o = o[a.shift()!] as Record<string, unknown>
  o[a[0]] = v
  return n as unknown as Leviers
}

export function valeur(p: Leviers, c: Ctl): unknown {
  if (c.lire) return c.lire(p)
  if (c.cle.startsWith('pret:')) return p.pretsParMarge.includes(c.cle.slice(5))
  return lireCle(p, c.cle)
}
export function changer(p: Leviers, c: Ctl, v: unknown): Leviers {
  if (c.ecrire) return c.ecrire(p, v)
  if (c.cle.startsWith('pret:')) {
    const id = c.cle.slice(5)
    return { ...p, pretsParMarge: v ? [...p.pretsParMarge.filter((x) => x !== id), id] : p.pretsParMarge.filter((x) => x !== id) }
  }
  return ecrireCle(p, c.cle, v)
}

/** Un levier. `effet` : la ligne qui dit ce qu'il change ; `avis` : un avertissement propre à ce levier. */
export function Levier({ c, p, depart, onChange, effet, avis }: { c: Ctl; p: Leviers; depart: Leviers; onChange: (v: unknown) => void; effet?: ReactNode; avis?: ReactNode }) {
  const v = valeur(p, c)
  const r = valeur(depart, c)
  const bas = (
    <>
      {c.note && <span className="b-ref">{c.note}</span>}
      {effet && <span className="sim-effet note">{effet}</span>}
      {avis && <span className="sim-avis note" role="note">{avis}</span>}
    </>
  )
  if (c.type === 'range') {
    const n = Number(v)
    const pos = ((n - c.min) / (c.max - c.min)) * 100
    const posRef = ((Number(r) - c.min) / (c.max - c.min)) * 100
    return (
      <label className="b-lever" data-levier={c.cle}>
        <span className="b-row">
          <span>{c.label}</span>
          <span className="b-val">{c.f(n)}</span>
        </span>
        <span className="b-range" style={{ ['--p' as string]: `${Math.max(0, Math.min(100, pos))}%` }}>
          {Number(r) !== n && posRef >= 0 && posRef <= 100 && <span className="b-tick" style={{ left: `${posRef}%` }} aria-hidden />}
          <input type="range" min={c.min} max={c.max} step={c.pas} value={Number.isFinite(n) ? n : c.min} aria-label={c.label} aria-valuetext={c.f(n)} onChange={(e) => onChange(Number(e.target.value))} />
        </span>
        {bas}
      </label>
    )
  }
  if (c.type === 'seg')
    return (
      <div className="b-lever" data-levier={c.cle}>
        <span>{c.label}</span>
        <span className="b-seg sim-seg" role="group" aria-label={c.label}>
          {c.choix.map(([val, l]) => (
            <button key={l} type="button" aria-pressed={v === val || (v == null && val === false)} onClick={() => onChange(val)}>{l}</button>
          ))}
        </span>
        {bas}
      </div>
    )
  if (c.type === 'check')
    return (
      <label className="b-lever sim-case" data-levier={c.cle}>
        <input type="checkbox" checked={Boolean(v)} onChange={(e) => onChange(e.target.checked)} />
        <span>
          {c.label}
          <span className="sim-case-bas">{bas}</span>
        </span>
      </label>
    )
  return (
    <label className="b-lever" data-levier={c.cle}>
      <span>{c.label}</span>
      <input className="inp" inputMode="decimal" defaultValue={String(v ?? '')} key={String(v)} onBlur={(e) => { const x = Number(e.target.value.replace(/\s/g, '').replace(',', '.')); if (Number.isFinite(x)) onChange(x) }} />
      {bas}
    </label>
  )
}

export const quand = (S: Resultat, t: number | null | undefined) => (t == null ? `après ${S.cal.yrOf(S.cal.T)}` : `${MOIS[S.cal.moOf(t) - 1]} ${S.cal.yrOf(t)}`)

export function Kpi({ titre, valeur, note, ton }: { titre: string; valeur: ReactNode; note?: ReactNode; ton?: 'bon' | 'mauvais' }) {
  return (
    <div className="b-card kpi">
      <span className="note b-muted">{titre}</span>
      <b className="b-num" style={ton ? { color: ton === 'bon' ? 'var(--good)' : 'var(--problem)' } : undefined}>{valeur}</b>
      {note && <span className="note b-muted">{note}</span>}
    </div>
  )
}

/** Tous les réglages du moteur, par groupe : le panneau « Tous les réglages ». Rien n'est retiré de l'ancien écran. */
export function tousLesReglages(base: Base, ref: Leviers): [string, Ctl[]][] {
  const cal = calendrier(base)
  const an0 = cal.anDebut
  const anH = cal.anNaissanceH
  const arrondi = (v: number, pas: number) => Math.max(pas, Math.ceil(v / pas) * pas)
  const budget: Ctl[] = base.depenses
    .filter((d) => d.base > 0 || d.cible > 0)
    .sort((a, b) => b.base - a.base)
    .map((d) => {
      const haut = arrondi(Math.max(d.base, d.cible) * 1.5, 1000)
      return { cle: `cibles.${d.id}`, type: 'range', label: d.label, min: 0, max: haut, pas: haut > 20000 ? 500 : 100, f: (v: number) => `${M(v / 12)}/mois · ${K(v)}/an`, note: d.note ?? `12 derniers mois : ${K(d.base)}` }
    })
  const prix = ref.chaletPrix || 100_000
  return [
    [
      'Dépenses, catégorie par catégorie',
      [
        ...budget,
        { cle: 'autresEco', type: 'range', label: 'Autres économies', min: 0, max: 3000, pas: 100, f: (v) => `${M(v)}/mois` },
        { cle: 'boni', type: 'range', label: 'Boni (100 % = le dernier reçu)', min: 0, max: 150, pas: 10, f: (v) => `${v} %`, note: base.revenus.boni ? `Dernier boni : ${M(base.revenus.boni)} net` : 'Aucun boni repéré dans les relevés' },
        { cle: 'sansBoni', type: 'check', label: 'Vivre sans le boni : il va entier aux dettes', note: 'Le budget du mois se fait sur le salaire seul.' },
        { cle: 'reeeStop', type: 'check', label: `Arrêter les cotisations REEE en ${an0 + 1}` },
        { cle: 'reeeEtudes', type: 'check', label: 'Payer les études avec le REEE (retraits pendant les études)', note: 'Décoché : vous payez les études de votre poche, comme aujourd’hui, et le REEE reste de côté. Un REEE jamais utilisé pour les études rend ses subventions.' },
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
        { cle: 'varEcart', type: 'range', label: 'Variation du taux de la banque (dettes à taux variable)', min: -2, max: 3, pas: 0.25, f: (v) => `${v > 0 ? '+' : ''}${pct(v, 2).replace(' %', '')} point${Math.abs(v) >= 2 ? 's' : ''}` },
        { cle: 'tauxChalet', type: 'range', label: 'Hypothèque du chalet au renouvellement', min: 2, max: 8, pas: 0.05, f: (v) => pct(v, 2) },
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
        { cle: 'hRrqAge', type: 'range', label: 'Sa RRQ à', min: 60, max: 72, pas: 1, f: (v) => `${v} ans` },
        { cle: 'dDep', type: 'range', label: `Départ de ${base.d.nom}`, min: an0 + 1, max: an0 + 16, pas: 1, f: (v) => String(v) },
        { cle: 'd65', type: 'num', label: `Année des 65 ans de ${base.d.nom}` },
        { cle: 'dRrqAge', type: 'range', label: 'Sa RRQ à', min: 60, max: 72, pas: 1, f: (v) => `${v} ans` },
        { cle: 'hPsvAge', type: 'range', label: `Pension de vieillesse de ${base.h.nom} à`, min: 65, max: 70, pas: 1, f: (v) => `${v} ans` },
        { cle: 'dPsvAge', type: 'range', label: `Pension de vieillesse de ${base.d.nom} à`, min: 65, max: 70, pas: 1, f: (v) => `${v} ans` },
        { cle: 'impotMode', type: 'seg', label: 'Impôt à la retraite', choix: [['fixe', 'Taux moyen fixe'], ['tranches', 'Par tranches (2026)']], lire: (p) => p.impotMode ?? 'fixe', note: 'Par tranches : un gros retrait paie un taux plus haut, un petit un taux plus bas. Estimation, sans les crédits d’âge et de pension.' },
        { cle: 'impot', type: 'range', label: 'Impôt moyen à la retraite (taux fixe)', min: 15, max: 40, pas: 1, f: (v) => `${v} %` },
        { cle: 'retDepActif', type: 'range', label: 'Dépenses des années actives de la retraite', min: 50, max: 130, pas: 5, f: (v) => `${v} % d’aujourd’hui`, lire: (p) => p.retDepActif ?? p.retDep, note: 'Voyages, loisirs : plus au début, tant que vous êtes en forme.' },
        { cle: 'ageActifFin', type: 'range', label: `Les dépenses commencent à baisser quand ${base.h.nom} a`, min: 60, max: 85, pas: 1, f: (v) => `${v} ans`, lire: (p) => p.ageActifFin ?? 70, note: 'Puis elles baissent peu à peu sur 10 ans.' },
        { cle: 'retDep', type: 'range', label: 'Dépenses une fois la baisse faite', min: 50, max: 100, pas: 5, f: (v) => `${v} % d’aujourd’hui` },
        { cle: 'pont', type: 'range', label: `Retrait d’appoint jusqu’à la RRQ de ${base.h.nom} (REER et CRI)`, min: 0, max: Math.max(20_000, Math.ceil((base.avoirs.regH + base.avoirs.regD) / 5 / 10_000) * 10_000), pas: 1000, f: (v) => (v ? `${K(v)}/an` : 'aucun'), lire: (p) => p.pont ?? 0, note: 'Au moins ce montant par an (dollars d’aujourd’hui) de la retraite à la RRQ, pour des années actives sans creux.' },
        { cle: 'frv', type: 'range', label: 'Retrait annuel des REER et CRI ensuite', min: 2, max: 15, pas: 0.5, f: (v) => `${pct(v)}/an`, note: `Au Québec, dès ${FRV_AGE_LIBRE} ans, un CRI (en FRV) n’a plus de maximum ; avant, ${pct(reglesDe(base).frvPlafondMoins55 ?? 6.25, 2)} au plus. Un minimum s’applique chaque année (celui d’un FERR).` },
      ],
    ],
    [
      'Rentes, en dollars d’aujourd’hui',
      [
        { cle: 'bn65', type: 'num', label: `Rente d’employeur de ${base.h.nom} à 65 ans` },
        { cle: 'hecOv', type: 'num', label: `Rente de ${base.d.nom} après 65 ans (0 = son relevé)` },
        { cle: 'autreH', type: 'num', label: `Autre rente de ${base.h.nom} dès 65 ans (ancien employeur)`, lire: (p) => p.autreH ?? 0 },
        { cle: 'cotRegH', type: 'num', label: `Cotisation REER retenue sur la paie de ${base.h.nom} ($ par an, jusqu’à la retraite)`, lire: (p) => p.cotRegH ?? 0 },
        { cle: 'rrqH', type: 'num', label: `RRQ de ${base.h.nom} à 65 ans` },
        { cle: 'psvH', type: 'num', label: `Pension de vieillesse de ${base.h.nom}` },
        { cle: 'dRrq', type: 'num', label: `RRQ de ${base.d.nom} à 65 ans` },
        { cle: 'dPsv', type: 'num', label: `Pension de vieillesse de ${base.d.nom}` },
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
