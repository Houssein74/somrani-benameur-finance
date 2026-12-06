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
                <title>{`${nomMois(m.mois)} ${m.mois.slice(0, 4)} : revenus ${dollars(m.revenus)}, dépenses ${dollars(m.depenses)}, sans compter le capital remboursé ${dollars(m.resultat)}`}</title>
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

/** Hook commun : la largeur réelle du graphique. */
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

/** Motif hachuré à 45° du mois incomplet (système de design : un mois en cours n'est jamais une barre pleine). */
function Hachures({ id }: { id: string }) {
  return (
    <defs>
      <pattern id={id} patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)">
        <rect width="6" height="6" fill="var(--data-soft)" />
        <line x1="0" y1="0" x2="0" y2="6" stroke="var(--data)" strokeWidth="2.5" />
      </pattern>
    </defs>
  )
}

/**
 * Des montants qui passent sous zéro (le flux de chaque mois). Système de design : barres en gris de référence,
 * le dernier mois en bleu « données » ; le sens se lit au signe et à la position, jamais à la seule couleur.
 * `incomplets` : mois dont un relevé manque (AAAA-MM), hachurés et marqués « incomplet ».
 * `vides` : mois sans aucun relevé : pas de barre, mention « pas de relevé ».
 */
export function PlusMoinsParMois({ donnees, libelle, positif = 'surplus', negatif = 'déficit', incomplets = [], vides = [] }: { donnees: MontantMois[]; libelle: string; positif?: string; negatif?: string; incomplets?: string[]; vides?: string[] }) {
  const estIncomplet = (m: string) => incomplets.includes(m)
  const estVide = (m: string) => vides.includes(m)
  const [actif, setActif] = useState<number | null>(null)
  const [boite, L] = useLargeur()
  const H = 230
  const etroit = L < 520
  const g = 50
  const b = 24
  const mesures = donnees.filter((d) => !estVide(d.mois))
  const max = Math.max(100, ...mesures.map((d) => Math.abs(d.cents)))
  const unite = pas(max)
  const haut = Math.ceil(Math.max(0, ...mesures.map((d) => d.cents)) / unite) * unite
  const bas = Math.ceil(Math.max(0, ...mesures.map((d) => -d.cents)) / unite) * unite
  const etendue = haut + bas || unite
  // Place en haut et en bas pour nommer les montants au bout des barres.
  const y = (v: number) => 22 + ((haut - v) / etendue) * (H - b - 22 - 18)
  const col = (L - g) / Math.max(1, donnees.length)
  const largeur = Math.max(4, Math.min(24, col - 10))
  const lignes = Array.from({ length: Math.round(etendue / unite) + 1 }, (_, i) => haut - i * unite)
  const d = actif != null ? donnees[actif] : null
  const kOuDollars = (v: number) => (etendue >= 500_000 ? k(v) : dollars(v))
  // Le dernier mois complet est mis en avant ; le plus bas est nommé s'il est sous zéro.
  const dernier = donnees.map((m) => !estIncomplet(m.mois) && !estVide(m.mois)).lastIndexOf(true)
  const plusBas = donnees.reduce((b, m, i) => (!estVide(m.mois) && (estVide(donnees[b].mois) || m.cents < donnees[b].cents) ? i : b), 0)
  return (
    <div className="g-fig" ref={boite} onMouseLeave={() => setActif(null)}>
      <svg viewBox={`0 0 ${L} ${H}`} style={{ height: H }} role="img" aria-label={libelle}>
        {incomplets.length > 0 && <Hachures id="g-hachures-pm" />}
        {lignes.map((v) => (
          <g key={v}>
            <line className={v === 0 ? 'g-base' : 'g-grid'} x1={g} x2={L} y1={y(v)} y2={y(v)} />
            <text x={g - 6} y={y(v) + 4} textAnchor="end">{v < 0 ? `−${kOuDollars(-v)}` : kOuDollars(v)}</text>
          </g>
        ))}
        {donnees.map((m, i) => {
          const x0 = g + i * col + col / 2
          const y0 = y(0)
          const y1 = y(m.cents)
          const h = Math.abs(y1 - y0)
          const r = Math.min(4, h, largeur / 2)
          const x = x0 - largeur / 2
          // Le bout arrondi est celui qui s'éloigne de zéro.
          const chemin = m.cents >= 0
            ? `M${x},${y0} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + largeur - r} Q${x + largeur},${y1} ${x + largeur},${y1 + r} V${y0} Z`
            : `M${x},${y0} V${y1 - r} Q${x},${y1} ${x + r},${y1} H${x + largeur - r} Q${x + largeur},${y1} ${x + largeur},${y1 - r} V${y0} Z`
          return (
            <g key={m.mois}>
              {actif === i && <rect x={g + i * col + 2} y={4} width={col - 4} height={H - b - 4} rx={6} fill="var(--surface-sunk)" />}
              {estVide(m.mois) ? (
                <text className="g-vide" x={x0} y={y0 - 6} textAnchor="middle">{etroit ? '–' : 'pas de relevé'}</text>
              ) : (
                <>
                  {m.cents !== 0 && <path d={chemin} fill={estIncomplet(m.mois) ? 'url(#g-hachures-pm)' : i === dernier ? 'var(--data)' : 'var(--data-ref)'} />}
                  {(i === dernier || estIncomplet(m.mois) || (i === plusBas && m.cents < 0)) && m.cents !== 0 && (
                    <text className="g-strong" x={x0} y={m.cents >= 0 ? y1 - 6 : y1 + 15} textAnchor={i === donnees.length - 1 ? 'end' : 'middle'}>
                      {m.cents > 0 ? '+' : ''}{dollars(m.cents)}{estIncomplet(m.mois) && !etroit ? ' (incomplet)' : ''}
                    </text>
                  )}
                </>
              )}
              {(!etroit || i % 2 === 0) && <text x={x0} y={H - 6} textAnchor="middle">{etroit ? nomMois(m.mois).slice(0, 3) : nomMois(m.mois)}</text>}
              <rect x={g + i * col} y={0} width={col} height={H} fill="transparent" onMouseEnter={() => setActif(i)} onClick={() => setActif(i)}>
                <title>{estVide(m.mois) ? `${nomMois(m.mois)} ${m.mois.slice(0, 4)} : pas de relevé` : `${nomMois(m.mois)} ${m.mois.slice(0, 4)} : ${m.cents > 0 ? '+' : ''}${dollars(m.cents)}${estIncomplet(m.mois) ? ' (incomplet)' : ''}`}</title>
              </rect>
            </g>
          )
        })}
      </svg>
      {d && actif != null && (
        <div className="g-tip is-on" style={{ left: Math.min(L - 80, Math.max(80, g + actif * col + col / 2)), top: Math.max(30, Math.min(y(d.cents), y(0))) }}>
          {nomMois(d.mois)} {d.mois.slice(0, 4)} · {estVide(d.mois) ? 'pas de relevé' : `${d.cents > 0 ? '+' : ''}${dollars(d.cents)}${estIncomplet(d.mois) ? ' (incomplet)' : ''}`}
        </div>
      )}
      <p className="g-legend">Au-dessus de zéro : {positif}. En dessous : {negatif}.{incomplets.length ? ' Hachuré : mois incomplet, un relevé manque.' : ''}{vides.length ? ' Sans barre : aucun relevé ce mois-là.' : ''}</p>
    </div>
  )
}

export type Point = { date: string; cents: number | null }

/** Une courbe dans le temps (valeur nette, solde d'une marge) ; le survol donne la valeur à la date. */
export function Courbe({ points, libelle, couleur = 'var(--data)' }: { points: Point[]; libelle: string; couleur?: string }) {
  const [actif, setActif] = useState<number | null>(null)
  const [boite, L] = useLargeur()
  const H = 180
  const g = 54
  const b = 24
  const connus = points.filter((p) => p.cents != null).map((p) => p.cents!)
  if (!connus.length) return null
  const min0 = Math.min(...connus)
  const max0 = Math.max(...connus)
  const marge = Math.max(1, (max0 - min0) * 0.1)
  const unite = pas(Math.max(100, max0 - min0 + 2 * marge))
  const bas = Math.floor((min0 - marge) / unite) * unite
  const haut = Math.ceil((max0 + marge) / unite) * unite
  const y = (v: number) => 8 + ((haut - v) / (haut - bas || 1)) * (H - b - 8)
  const pasX = (L - g - 12) / Math.max(1, points.length - 1)
  const x = (i: number) => g + 6 + i * pasX
  const lignes = Array.from({ length: Math.round((haut - bas) / unite) + 1 }, (_, i) => bas + i * unite)
  const trace = points.map((p, i) => (p.cents == null ? null : `${x(i)},${y(p.cents)}`)).filter(Boolean).join(' L')
  const etiquette = (v: number) => (unite >= 1_000_000 && Math.abs(v) >= 100_000_000 ? `${(v / 100_000_000).toFixed(2).replace('.', ',')}${NB}M$` : unite >= 100_000 ? k(v) : dollars(v))
  const d = actif != null ? points[actif] : null
  const nomDate = (iso: string) => `${nomMois(iso)} ${iso.slice(0, 4)}`
  return (
    <div className="g-fig" ref={boite} onMouseLeave={() => setActif(null)}>
      <svg viewBox={`0 0 ${L} ${H}`} style={{ height: H }} role="img" aria-label={libelle}>
        {lignes.map((v) => (
          <g key={v}>
            <line className={v === 0 ? 'g-base' : 'g-grid'} x1={g} x2={L} y1={y(v)} y2={y(v)} />
            <text x={g - 6} y={y(v) + 4} textAnchor="end">{v < 0 ? `−${etiquette(-v)}` : etiquette(v)}</text>
          </g>
        ))}
        <path d={`M${trace}`} fill="none" stroke={couleur} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {points.map((p, i) => (
          <g key={p.date}>
            {p.cents != null && actif === i && <circle cx={x(i)} cy={y(p.cents)} r={5} fill={couleur} stroke="var(--surface)" strokeWidth={2} />}
            {(i === 0 || i === points.length - 1 || (L >= 520 && i % 3 === 0)) && <text x={x(i)} y={H - 6} textAnchor={i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'}>{nomDate(p.date)}</text>}
            <rect x={x(i) - pasX / 2} y={0} width={pasX} height={H} fill="transparent" onMouseEnter={() => setActif(i)} onClick={() => setActif(i)}>
              <title>{`${nomDate(p.date)} : ${p.cents == null ? 'inconnu' : dollars(p.cents)}`}</title>
            </rect>
          </g>
        ))}
      </svg>
      {d && actif != null && d.cents != null && (
        <div className="g-tip is-on" style={{ left: Math.min(L - 90, Math.max(90, x(actif))), top: Math.max(30, y(d.cents)) }}>
          {nomDate(d.date)} · {dollars(d.cents)}
        </div>
      )}
    </div>
  )
}

export type Serie = { nom: string; couleur: string; valeurs: (number | null)[]; pointille?: boolean }

/** Plusieurs courbes sur les mêmes années (dette totale de deux scénarios) ; le survol donne chaque valeur. */
export function Courbes({ etiquettes, series, libelle }: { etiquettes: string[]; series: Serie[]; libelle: string }) {
  const [actif, setActif] = useState<number | null>(null)
  const [boite, L] = useLargeur()
  const H = 200
  const g = 58
  const b = 24
  const toutes = series.flatMap((s) => s.valeurs.filter((v): v is number => v != null))
  if (!toutes.length) return null
  const max0 = Math.max(0, ...toutes)
  const min0 = Math.min(0, ...toutes)
  const unite = pas(Math.max(100, max0 - min0))
  const haut = Math.ceil(max0 / unite) * unite
  const bas = Math.floor(min0 / unite) * unite
  const y = (v: number) => 8 + ((haut - v) / (haut - bas || 1)) * (H - b - 8)
  const n = etiquettes.length
  const pasX = (L - g - 12) / Math.max(1, n - 1)
  const x = (i: number) => g + 6 + i * pasX
  const lignes = Array.from({ length: Math.round((haut - bas) / unite) + 1 }, (_, i) => bas + i * unite)
  const etiquette = (v: number) => (Math.abs(v) >= 100_000_000 ? `${(v / 100_000_000).toFixed(unite >= 10_000_000 ? 1 : 2).replace('.', ',')}${NB}M$` : unite >= 100_000 ? k(v) : dollars(v))
  const chaque = Math.max(1, Math.ceil(n / (L < 520 ? 4 : 8)))
  return (
    <div className="g-fig" ref={boite} onMouseLeave={() => setActif(null)}>
      <svg viewBox={`0 0 ${L} ${H}`} style={{ height: H }} role="img" aria-label={libelle}>
        {lignes.map((v) => (
          <g key={v}>
            <line className={v === 0 ? 'g-base' : 'g-grid'} x1={g} x2={L} y1={y(v)} y2={y(v)} />
            <text x={g - 6} y={y(v) + 4} textAnchor="end">{v < 0 ? `−${etiquette(-v)}` : etiquette(v)}</text>
          </g>
        ))}
        {actif != null && <line x1={x(actif)} x2={x(actif)} y1={8} y2={H - b} stroke="var(--line)" />}
        {series.map((s) => {
          const d = s.valeurs.map((v, i) => (v == null ? null : `${x(i)},${y(v)}`)).filter(Boolean).join(' L')
          return <path key={s.nom} d={`M${d}`} fill="none" stroke={s.couleur} strokeWidth={2} strokeDasharray={s.pointille ? '5 4' : undefined} strokeLinejoin="round" strokeLinecap="round" />
        })}
        {actif != null && series.map((s) => (s.valeurs[actif] != null ? <circle key={s.nom} cx={x(actif)} cy={y(s.valeurs[actif]!)} r={4.5} fill={s.couleur} stroke="var(--surface)" strokeWidth={2} /> : null))}
        {etiquettes.map((e, i) => (
          <g key={e + i}>
            {((i % chaque === 0 && (i === n - 1 || n - 1 - i >= chaque * 0.6)) || i === n - 1) && <text x={x(i)} y={H - 6} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}>{e}</text>}
            <rect x={x(i) - pasX / 2} y={0} width={pasX} height={H} fill="transparent" onMouseEnter={() => setActif(i)} onClick={() => setActif(i)}>
              <title>{`${e} : ${series.map((s) => `${s.nom} ${s.valeurs[i] == null ? '—' : dollars(s.valeurs[i]!)}`).join(', ')}`}</title>
            </rect>
          </g>
        ))}
      </svg>
      {actif != null && (
        <div className="g-tip is-on" style={{ left: Math.min(L - 110, Math.max(110, x(actif))), top: 30, whiteSpace: 'normal', width: 200 }}>
          {etiquettes[actif]} · {series.map((s) => `${s.nom} ${s.valeurs[actif] == null ? '—' : dollars(s.valeurs[actif]!)}`).join(' · ')}
        </div>
      )}
      <div className="g-legend">
        {series.map((s) => (
          <span key={s.nom}><i className="sw" style={{ background: s.couleur }} />{s.nom}</span>
        ))}
      </div>
    </div>
  )
}
