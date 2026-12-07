'use client'
import '@/styles/projection.css'
// Les graphiques de projection du simulateur, dans le système de Boussole : un axe du temps réel (en années, avec les
// mois), des repères pointillés nommés (retraites, vente du chalet), une fourchette en `data-soft`, un survol qui
// donne les montants exacts. Les montants sont en dollars (pas en cents).
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'

const NB = ' '
const nf = (d: number) => new Intl.NumberFormat('fr-CA', { minimumFractionDigits: d, maximumFractionDigits: d })
const esp = (s: string) => s.replace(/[   ]/g, NB)
const signe = (v: number) => (v < 0 ? '−' : '')
/** Montant arrondi pour les axes et les étiquettes : 473 k$, 1,25 M$. */
export const kd = (v: number) => {
  const a = Math.abs(v)
  if (a >= 999_500) return `${signe(v)}${esp(nf(2).format(a / 1e6))}${NB}M$`
  if (a >= 1_000) return `${signe(v)}${esp(nf(0).format(a / 1e3))}${NB}k$`
  return `${signe(v)}${esp(nf(0).format(a))}${NB}$`
}
const dol = (v: number) => `${signe(v)}${esp(nf(0).format(Math.abs(Math.round(v))))}${NB}$`

function useLargeur() {
  const boite = useRef<HTMLDivElement>(null)
  const [L, setL] = useState(640)
  useEffect(() => {
    const el = boite.current
    if (!el) return
    const o = new ResizeObserver(([e]) => setL(Math.max(280, Math.round(e.contentRect.width))))
    o.observe(el)
    return () => o.disconnect()
  }, [])
  return [boite, L] as const
}

/** Un pas d'axe « rond » (1, 2, 2,5 ou 5 × 10^n) pour environ 4 lignes de grille. */
function pas(etendue: number) {
  const brut = Math.max(1, etendue) / 4
  const p = 10 ** Math.floor(Math.log10(brut))
  return [1, 2, 2.5, 5, 10].map((x) => x * p).find((x) => x >= brut) ?? brut
}

/** Un événement sur l'axe du temps : position en années (2039,5 = juillet 2039) et un mot. */
export type Repere = { x: number; mot: string }
type Cadre = { L: number; H: number; g: number; d: number; h: number; b: number; x: (t: number) => number; y: (v: number) => number; lignes: number[] }

function cadre(L: number, H: number, domaine: [number, number], min: number, max: number, reperes: number): Cadre {
  const g = 52
  const d = 10
  const h = 8 + Math.min(3, reperes) * 14
  const b = 24
  const unite = pas(max - Math.min(0, min))
  const haut = Math.max(unite, Math.ceil(max / unite) * unite)
  const bas = Math.min(0, Math.floor(min / unite) * unite)
  // Arrondi au centième : le moteur tourne côté serveur et côté navigateur, et leurs derniers chiffres peuvent
  // différer (Math.pow) ; sans arrondi, React signale une hydratation qui ne correspond pas.
  const r2 = (v: number) => Math.round(v * 100) / 100
  const y = (v: number) => r2(h + ((haut - v) / (haut - bas || 1)) * (H - b - h))
  const x = (t: number) => r2(g + ((t - domaine[0]) / (domaine[1] - domaine[0] || 1)) * (L - g - d))
  const lignes = Array.from({ length: Math.round((haut - bas) / unite) + 1 }, (_, i) => bas + i * unite)
  return { L, H, g, d, h, b, x, y, lignes }
}

function Axes({ c, domaine }: { c: Cadre; domaine: [number, number] }) {
  const chaque = c.L < 520 ? 5 : c.L < 900 ? 2 : 1
  const ans: number[] = []
  for (let a = Math.ceil(domaine[0]); a < domaine[1]; a++) if (a % chaque === 0 && c.x(a + 0.5) <= c.L - c.d) ans.push(a)
  return (
    <>
      {c.lignes.map((v) => (
        <g key={v}>
          <line className={v === 0 ? 'g-base' : 'g-grid'} x1={c.g} x2={c.L - c.d} y1={c.y(v)} y2={c.y(v)} />
          <text x={c.g - 6} y={c.y(v) + 4} textAnchor="end">{kd(v)}</text>
        </g>
      ))}
      {ans.map((a) => (
        <text key={a} x={c.x(a + 0.5)} y={c.H - 6} textAnchor="middle">{a}</text>
      ))}
    </>
  )
}

function Reperes({ c, reperes }: { c: Cadre; reperes: Repere[] }) {
  const tries = [...reperes].sort((a, b) => a.x - b.x)
  return (
    <>
      {tries.map((r, i) => {
        const X = c.x(r.x)
        const droite = X > c.L - 110
        return (
          <g key={r.mot + r.x}>
            <line className="g-evt" x1={X} x2={X} y1={c.h - 4} y2={c.H - c.b} strokeDasharray="2 3" />
            <text x={droite ? X - 4 : X + 4} y={12 + (i % 3) * 14} textAnchor={droite ? 'end' : 'start'}>{r.mot}</text>
          </g>
        )
      })}
    </>
  )
}

function Bulle({ L, x, y, children }: { L: number; x: number; y: number; children: ReactNode }) {
  const l = Math.min(L - 130, Math.max(130, x))
  return (
    <div className="g-tip g-tip--bloc is-on" style={{ left: l, top: y }}>
      {children}
    </div>
  )
}

const Ligne = ({ nom, v, pastille, fort }: { nom: ReactNode; v: string; pastille?: ReactNode; fort?: boolean }) => (
  <div className={`g-tip-l${fort ? ' is-fort' : ''}`}>
    <span>{pastille}{nom}</span>
    <b>{v}</b>
  </div>
)

export type BandeEmpilee = { nom: string; valeurs: number[]; couleur: string; opacite: number }
export type LigneSerie = { nom: string; valeurs: number[]; couleur: string; pointille?: boolean }

/**
 * Des aires empilées (une par dette ou par avoir), nommées sur l'aire quand elle a la place, avec des lignes par-dessus
 * (total d'un autre scénario en pointillé, valeur nette) et une fourchette derrière.
 */
export function AiresEmpilees({
  xs, titres, bandes, lignes = [], fourchette, reperes, domaine, libelle, hauteur = 280, totalNom,
}: {
  xs: number[]
  titres: string[]
  bandes: BandeEmpilee[]
  lignes?: LigneSerie[]
  fourchette?: { nom: string; bas: number[]; haut: number[]; devant?: boolean }
  reperes: Repere[]
  domaine: [number, number]
  libelle: string
  hauteur?: number
  totalNom?: string
}) {
  const [boite, L] = useLargeur()
  const [actif, setActif] = useState<number | null>(null)
  const idMotif = useId().replace(/:/g, '')
  const visibles = bandes.filter((b) => b.valeurs.some((v) => v >= 1))
  const totaux = xs.map((_, i) => visibles.reduce((a, b) => a + Math.max(0, b.valeurs[i]), 0))
  const max = Math.max(1, ...totaux, ...lignes.flatMap((l) => l.valeurs), ...(fourchette?.haut ?? []))
  const min = Math.min(0, ...lignes.flatMap((l) => l.valeurs), ...(fourchette?.bas ?? []))
  const c = cadre(L, hauteur, domaine, min, max, reperes.length)
  const cumul = xs.map(() => 0)
  const aires = visibles.map((b) => {
    const bas = cumul.slice()
    const haut = xs.map((_, i) => (cumul[i] += Math.max(0, b.valeurs[i])))
    const d = `M${xs.map((t, i) => `${c.x(t)},${c.y(haut[i])}`).join('L')}L${xs.map((t, i) => `${c.x(t)},${c.y(bas[i])}`).reverse().join('L')}Z`
    // L'étiquette va là où l'aire est la plus épaisse, si le nom y tient.
    let meilleur = -1
    let ep = 0
    xs.forEach((t, i) => {
      const e = c.y(bas[i]) - c.y(haut[i])
      const X = c.x(t)
      if (e > ep && X - c.g > 30 && c.L - c.d - X > 30) {
        ep = e
        meilleur = i
      }
    })
    const largeurNom = b.nom.length * 7.2
    const place = meilleur >= 0 && ep >= 18 ? { x: Math.min(c.L - c.d - largeurNom / 2 - 4, Math.max(c.g + largeurNom / 2 + 4, c.x(xs[meilleur]))), y: (c.y(bas[meilleur]) + c.y(haut[meilleur])) / 2 + 4 } : null
    return { b, d, place }
  })
  const chemin = (v: number[]) => `M${xs.map((t, i) => `${c.x(t)},${c.y(v[i])}`).join('L')}`
  const zone = fourchette ? `M${xs.map((t, i) => `${c.x(t)},${c.y(fourchette.haut[i])}`).join('L')}L${xs.map((t, i) => `${c.x(t)},${c.y(fourchette.bas[i])}`).reverse().join('L')}Z` : ''
  const pasX = (c.L - c.g - c.d) / Math.max(1, xs.length - 1)
  const a = actif
  return (
    <div className="g-fig" ref={boite} onMouseLeave={() => setActif(null)}>
      <svg viewBox={`0 0 ${L} ${hauteur}`} style={{ height: hauteur }} role="img" aria-label={libelle}>
        <Axes c={c} domaine={domaine} />
        <defs>
          <pattern id={`hachures-${idMotif}`} width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1={0} y1={0} x2={0} y2={6} stroke="var(--hachures)" strokeWidth={1.5} />
          </pattern>
        </defs>
        {fourchette && !fourchette.devant && <path d={zone} fill={`url(#hachures-${idMotif})`} fillOpacity={0.55} />}
        {aires.map(({ b, d }) => (
          <path key={b.nom} d={d} fill={b.couleur} fillOpacity={b.opacite} stroke="var(--surface)" strokeWidth={1.5} strokeLinejoin="round" />
        ))}
        {fourchette?.devant && <path d={zone} fill={`url(#hachures-${idMotif})`} fillOpacity={0.6} stroke="var(--hachures)" strokeOpacity={0.6} strokeWidth={1} />}
        {lignes.map((l) => (
          <path key={l.nom} d={chemin(l.valeurs)} fill="none" stroke={l.couleur} strokeWidth={2} strokeDasharray={l.pointille ? '5 4' : undefined} strokeLinejoin="round" strokeLinecap="round" />
        ))}
        <Reperes c={c} reperes={reperes} />
        {aires.map(({ b, place }) => place && <text key={b.nom} className="g-strong" x={place.x} y={place.y} textAnchor="middle">{b.nom}</text>)}
        {a != null && <line x1={c.x(xs[a])} x2={c.x(xs[a])} y1={c.h - 4} y2={c.H - c.b} stroke="var(--ink-muted)" />}
        {a != null && lignes.map((l) => <circle key={l.nom} cx={c.x(xs[a])} cy={c.y(l.valeurs[a])} r={4} fill={l.couleur} stroke="var(--surface)" strokeWidth={2} />)}
        {xs.map((t, i) => (
          <rect key={i} x={c.x(t) - pasX / 2} y={0} width={pasX} height={hauteur} fill="transparent" onMouseEnter={() => setActif(i)} onClick={() => setActif(i)}>
            <title>{`${titres[i]} : ${visibles.map((b) => `${b.nom} ${dol(b.valeurs[i])}`).join(', ')}`}</title>
          </rect>
        ))}
      </svg>
      {a != null && (
        <Bulle L={L} x={c.x(xs[a])} y={Math.max(70, c.y(totaux[a]))}>
          <div className="g-tip-t">{titres[a]}</div>
          {[...visibles].reverse().filter((b) => Math.abs(b.valeurs[a]) >= 1).map((b) => (
            <Ligne key={b.nom} nom={b.nom} v={kd(b.valeurs[a])} pastille={<i className="sw" style={{ background: b.couleur, opacity: Math.max(0.35, b.opacite) }} />} />
          ))}
          {totalNom && <Ligne nom={totalNom} v={kd(totaux[a])} fort />}
          {lignes.map((l) => <Ligne key={l.nom} nom={l.nom} v={kd(l.valeurs[a])} pastille={<i className={l.pointille ? 'tr tr--pointille' : 'tr'} style={{ borderColor: l.couleur }} />} />)}
          {fourchette && <Ligne nom={fourchette.nom} v={`${kd(fourchette.bas[a])} à ${kd(fourchette.haut[a])}`} />}
        </Bulle>
      )}
      <div className="g-legend">
        {/* Toutes les aires, dans l'ordre de la pile vue de haut en bas. */}
        {[...aires].reverse().map(({ b }) => (
          <span key={b.nom}><i className="sw" style={{ background: b.couleur, opacity: Math.max(0.35, b.opacite) }} />{b.nom}</span>
        ))}
        {lignes.map((l) => (
          <span key={l.nom}><i className={l.pointille ? 'tr tr--pointille' : 'tr'} style={{ borderColor: l.couleur }} />{l.nom}</span>
        ))}
        {fourchette && <span><i className="sw sw--hachures" />{fourchette.nom}</span>}
      </div>
    </div>
  )
}

export type BarreAn = {
  an: number
  /** Début et fin de la période couverte, en années (la première peut ne couvrir qu'un mois). */
  de: number
  a: number
  v: number
  ref?: number
  titre: string
  details: [string, string][]
}

/** Le surplus ou le déficit de chaque année : une colonne par année, l'autre scénario en trait gris. */
export function SurplusParAn({ barres, refNom, reperes, domaine, libelle }: { barres: BarreAn[]; refNom?: string; reperes: Repere[]; domaine: [number, number]; libelle: string }) {
  const [boite, L] = useLargeur()
  const [actif, setActif] = useState<number | null>(null)
  const H = 240
  const vals = barres.flatMap((b) => (b.ref == null ? [b.v] : [b.v, b.ref]))
  const c = cadre(L, H, domaine, Math.min(0, ...vals), Math.max(0, ...vals), reperes.length)
  const y0 = c.y(0)
  const d = actif != null ? barres[actif] : null
  return (
    <div className="g-fig" ref={boite} onMouseLeave={() => setActif(null)}>
      <svg viewBox={`0 0 ${L} ${H}`} style={{ height: H }} role="img" aria-label={libelle}>
        <Axes c={c} domaine={domaine} />
        {barres.map((b, i) => {
          const x0 = c.x(b.de)
          const x1 = c.x(b.a)
          const l = Math.max(2, x1 - x0 - 2)
          const x = x0 + 1
          const y1 = c.y(b.v)
          const h = Math.abs(y1 - y0)
          const r = Math.min(4, h, l / 2)
          const p = b.v >= 0
            ? `M${x},${y0} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + l - r} Q${x + l},${y1} ${x + l},${y1 + r} V${y0} Z`
            : `M${x},${y0} V${y1 - r} Q${x},${y1} ${x + r},${y1} H${x + l - r} Q${x + l},${y1} ${x + l},${y1 - r} V${y0} Z`
          return (
            <g key={b.an}>
              {actif === i && <rect x={x0} y={c.h - 4} width={x1 - x0} height={c.H - c.b - c.h + 4} rx={4} fill="var(--surface-sunk)" />}
              {Math.abs(b.v) >= 1 && <path d={p} fill={b.v >= 0 ? 'var(--data)' : 'var(--problem)'} />}
              {b.ref != null && <line x1={x0} x2={x0 + l + 2} y1={c.y(b.ref)} y2={c.y(b.ref)} stroke="var(--ink-muted)" strokeWidth={2} strokeLinecap="round" />}
            </g>
          )
        })}
        <line className="g-base" x1={c.g} x2={c.L - c.d} y1={y0} y2={y0} />
        <Reperes c={c} reperes={reperes} />
        {barres.map((b, i) => (
          <rect key={b.an} x={c.x(b.de)} y={0} width={Math.max(4, c.x(b.a) - c.x(b.de))} height={H} fill="transparent" onMouseEnter={() => setActif(i)} onClick={() => setActif(i)}>
            <title>{`${b.titre} : ${b.v >= 0 ? 'surplus' : 'déficit'} ${dol(b.v)}`}</title>
          </rect>
        ))}
      </svg>
      {d && actif != null && (
        <Bulle L={L} x={c.x((d.de + d.a) / 2)} y={Math.max(70, Math.min(c.y(d.v), y0))}>
          <div className="g-tip-t">{d.titre}</div>
          <Ligne nom={d.v >= 0 ? 'Surplus' : 'Déficit'} v={dol(d.v)} fort />
          {d.details.map(([n, v]) => <Ligne key={n} nom={n} v={v} />)}
          {refNom && d.ref != null && <Ligne nom={refNom} v={dol(d.ref)} pastille={<i className="tr" style={{ borderColor: 'var(--ink-muted)' }} />} />}
        </Bulle>
      )}
      <div className="g-legend">
        <span><i className="sw" style={{ background: 'var(--data)' }} />Surplus</span>
        <span><i className="sw" style={{ background: 'var(--problem)' }} />Déficit, payé par la marge</span>
        {refNom && <span><i className="tr" style={{ borderColor: 'var(--ink-muted)' }} />{refNom}</span>}
      </div>
    </div>
  )
}
