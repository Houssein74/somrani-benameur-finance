'use client'
// Graphiques de Boussole, en SVG simple (le système de design : traits fins, grille discrète, info-bulle au survol).
import { useEffect, useRef, useState } from 'react'

const NB = ' '
const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juill.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']
const nomMois = (m: string) => MOIS[Number(m.slice(5, 7)) - 1]
const k = (cents: number) => `${Math.round(cents / 100_000)}${NB}k$`
const dollars = (cents: number) => `${cents < 0 ? '−' : ''}${new Intl.NumberFormat('fr-CA', { maximumFractionDigits: 0 }).format(Math.round(Math.abs(cents) / 100)).replace(/[   ]/g, NB)}${NB}$`

/** Un pas d'axe « rond » (1, 2 ou 5 × 10^n) pour environ 4 lignes de grille. */
function pas(max: number): number {
  const brut = max / 4
  const p = 10 ** Math.floor(Math.log10(brut))
  return [1, 2, 5, 10].map((x) => x * p).find((x) => x >= brut) ?? brut
}

export type BarreMois = { mois: string; revenus: number; depenses: number; resultat: number }

/** Revenus et dépenses de chaque mois, côte à côte ; le survol donne les montants et le résultat du mois. */
export function RevenusDepensesParMois({ donnees }: { donnees: BarreMois[] }) {
  const [actif, setActif] = useState<number | null>(null)
  // Dessiné à la largeur réelle : le texte garde sa taille, sur un téléphone comme sur un grand écran.
  const boite = useRef<HTMLDivElement>(null)
  const [L, setL] = useState(640)
  useEffect(() => {
    const el = boite.current
    if (!el) return
    const o = new ResizeObserver(([e]) => setL(Math.max(280, Math.round(e.contentRect.width))))
    o.observe(el)
    return () => o.disconnect()
  }, [])
  const H = 220
  const etroit = L < 520
  const g = 44 // marge gauche (axe)
  const b = 24 // marge basse (mois)
  const max = Math.max(1, ...donnees.flatMap((d) => [d.revenus, d.depenses]))
  const unite = pas(max)
  const haut = Math.ceil(max / unite) * unite
  const y = (v: number) => H - b - (Math.max(0, v) / haut) * (H - b - 8)
  const col = (L - g) / donnees.length
  const largeur = Math.max(3, Math.min(18, (col - 8) / 2))
  const lignes = Array.from({ length: Math.round(haut / unite) + 1 }, (_, i) => i * unite)
  const d = actif != null ? donnees[actif] : null
  return (
    <div className="g-fig" ref={boite} onMouseLeave={() => setActif(null)}>
      <svg viewBox={`0 0 ${L} ${H}`} style={{ height: H }} role="img" aria-label="Revenus et dépenses de chaque mois">
        {lignes.map((v) => (
          <g key={v}>
            <line className={v === 0 ? 'g-base' : 'g-grid'} x1={g} x2={L} y1={y(v)} y2={y(v)} />
            <text x={g - 6} y={y(v) + 4} textAnchor="end">{k(v)}</text>
          </g>
        ))}
        {donnees.map((m, i) => {
          const x0 = g + i * col + col / 2
          return (
            <g key={m.mois}>
              {actif === i && <rect x={g + i * col + 2} y={4} width={col - 4} height={H - b - 4} rx={6} fill="var(--surface-sunk)" />}
              <path d={barre(x0 - largeur - 1, y(m.revenus), largeur, H - b)} fill="var(--data)" />
              <path d={barre(x0 + 1, y(m.depenses), largeur, H - b)} fill="var(--data-ref)" />
              {(!etroit || i % 2 === 0) && <text x={x0} y={H - 6} textAnchor="middle">{etroit ? nomMois(m.mois).slice(0, 3) : nomMois(m.mois)}</text>}
              <rect x={g + i * col} y={0} width={col} height={H} fill="transparent" onMouseEnter={() => setActif(i)} onClick={() => setActif(i)}>
                <title>{`${nomMois(m.mois)} ${m.mois.slice(0, 4)} : revenus ${dollars(m.revenus)}, dépenses ${dollars(m.depenses)}, résultat ${dollars(m.resultat)}`}</title>
              </rect>
            </g>
          )
        })}
      </svg>
      {d && actif != null && (
        <div className="g-tip is-on" style={{ left: Math.min(L - 120, Math.max(120, g + actif * col + col / 2)), top: Math.max(40, Math.min(y(d.revenus), y(d.depenses))), whiteSpace: etroit ? 'normal' : 'nowrap', width: etroit ? 220 : undefined }}>
          {nomMois(d.mois)} {d.mois.slice(0, 4)} · revenus {dollars(d.revenus)} · dépenses {dollars(d.depenses)} · {d.resultat >= 0 ? '+' : ''}{dollars(d.resultat)}
        </div>
      )}
      <div className="g-legend">
        <span><i className="sw" style={{ background: 'var(--data)' }} />Revenus</span>
        <span><i className="sw" style={{ background: 'var(--data-ref)' }} />Dépenses</span>
      </div>
    </div>
  )
}

/** Barre au bout arrondi (4 px), posée sur la ligne de base. */
function barre(x: number, yHaut: number, l: number, yBas: number): string {
  const h = Math.max(0, yBas - yHaut)
  const r = Math.min(4, h, l / 2)
  return `M${x},${yBas} V${yHaut + r} Q${x},${yHaut} ${x + r},${yHaut} H${x + l - r} Q${x + l},${yHaut} ${x + l},${yHaut + r} V${yBas} Z`
}

export type MontantMois = { mois: string; cents: number }

/** Une seule série, mois par mois (par exemple un marchand) ; le survol donne le montant du mois. */
export function BarresParMois({ donnees, libelle }: { donnees: MontantMois[]; libelle: string }) {
  const [actif, setActif] = useState<number | null>(null)
  const boite = useRef<HTMLDivElement>(null)
  const [L, setL] = useState(640)
  useEffect(() => {
    const el = boite.current
    if (!el) return
    const o = new ResizeObserver(([e]) => setL(Math.max(280, Math.round(e.contentRect.width))))
    o.observe(el)
    return () => o.disconnect()
  }, [])
  const H = 170
  const etroit = L < 520
  const g = 44
  const b = 24
  const max = Math.max(100, ...donnees.map((d) => d.cents))
  const unite = pas(max)
  const haut = Math.ceil(max / unite) * unite
  const y = (v: number) => H - b - (Math.max(0, v) / haut) * (H - b - 8)
  const col = (L - g) / Math.max(1, donnees.length)
  const largeur = Math.max(4, Math.min(24, col - 10))
  const lignes = Array.from({ length: Math.round(haut / unite) + 1 }, (_, i) => i * unite)
  const d = actif != null ? donnees[actif] : null
  const kOuDollars = (v: number) => (haut >= 500_000 ? k(v) : dollars(v))
  return (
    <div className="g-fig" ref={boite} onMouseLeave={() => setActif(null)}>
      <svg viewBox={`0 0 ${L} ${H}`} style={{ height: H }} role="img" aria-label={libelle}>
        {lignes.map((v) => (
          <g key={v}>
            <line className={v === 0 ? 'g-base' : 'g-grid'} x1={g} x2={L} y1={y(v)} y2={y(v)} />
            <text x={g - 6} y={y(v) + 4} textAnchor="end">{kOuDollars(v)}</text>
          </g>
        ))}
        {donnees.map((m, i) => {
          const x0 = g + i * col + col / 2
          return (
            <g key={m.mois}>
              {actif === i && <rect x={g + i * col + 2} y={4} width={col - 4} height={H - b - 4} rx={6} fill="var(--surface-sunk)" />}
              {m.cents > 0 && <path d={barre(x0 - largeur / 2, y(m.cents), largeur, H - b)} fill="var(--data)" />}
              {(!etroit || i % 2 === 0) && <text x={x0} y={H - 6} textAnchor="middle">{etroit ? nomMois(m.mois).slice(0, 3) : nomMois(m.mois)}</text>}
              <rect x={g + i * col} y={0} width={col} height={H} fill="transparent" onMouseEnter={() => setActif(i)} onClick={() => setActif(i)}>
                <title>{`${nomMois(m.mois)} ${m.mois.slice(0, 4)} : ${dollars(m.cents)}`}</title>
              </rect>
            </g>
          )
        })}
      </svg>
      {d && actif != null && (
        <div className="g-tip is-on" style={{ left: Math.min(L - 80, Math.max(80, g + actif * col + col / 2)), top: Math.max(30, y(d.cents)) }}>
          {nomMois(d.mois)} {d.mois.slice(0, 4)} · {dollars(d.cents)}
        </div>
      )}
    </div>
  )
}
