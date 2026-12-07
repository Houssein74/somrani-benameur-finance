// Placements : positions lues sur les relevés de placement, valorisées au cours de clôture (titres américains) ou à
// la valeur du dernier relevé (fonds, titres sans source gratuite). La concentration est un constat, pas un conseil.
import { and, desc, eq, inArray, lte } from 'drizzle-orm'
import type { BD } from '../db'
import * as s from '../db/schema'
import { reconciliation } from '../analyses'
import { soldes } from '../ensemble'

const PLACEMENT = ['reer', 'celi', 'reee', 'cri', 'courtage', 'rente']

export type PositionValorisee = {
  compteId: string
  compte: string
  typeCompte: string
  titreId: string
  titre: string
  symbole: string | null
  devise: string
  date: string // date du relevé
  quantite: number
  valeurReleveCents: number | null
  /** Valeur retenue : au cours du jour si coté, sinon celle du relevé. */
  valeurCents: number
  coursCad: number | null
  coursDate: string | null
  variationJour: number | null // en fraction (0,012 = +1,2 %)
}

function tauxAu(t: BD, date: string): number | null {
  return t.select().from(s.change).where(and(eq(s.change.paire, 'USDCAD'), lte(s.change.date, date))).orderBy(desc(s.change.date)).limit(1).get()?.taux ?? null
}

/** Les positions du dernier relevé de chaque compte de placement, valorisées. */
export function positionsActuelles(t: BD): PositionValorisee[] {
  const comptes = t.select().from(s.compte).where(and(inArray(s.compte.type, PLACEMENT as (typeof s.TYPES_COMPTE)[number][]), eq(s.compte.actif, true))).all()
  const titres = new Map(t.select().from(s.titre).all().map((x) => [x.id, x]))
  const res: PositionValorisee[] = []
  for (const c of comptes) {
    const der = t.select({ d: s.position.date }).from(s.position).where(eq(s.position.compteId, c.id)).orderBy(desc(s.position.date)).limit(1).get()
    if (!der) continue
    for (const p of t.select().from(s.position).where(and(eq(s.position.compteId, c.id), eq(s.position.date, der.d))).all()) {
      const ti = titres.get(p.titreId)
      if (!ti) continue
      const cs = ti.source === 'twelvedata' ? t.select().from(s.cours).where(eq(s.cours.titreId, ti.id)).orderBy(desc(s.cours.date)).limit(2).all() : []
      let coursCad: number | null = null
      let variationJour: number | null = null
      if (cs.length) {
        const fx = ti.devise === 'USD' ? tauxAu(t, cs[0].date) : 1
        if (fx) coursCad = cs[0].cloture * fx
        if (cs[1]) variationJour = cs[0].cloture / cs[1].cloture - 1
      }
      // Le cours ne remplace la valeur du relevé que s'il est plus récent que le relevé.
      const coteApres = coursCad != null && cs[0].date > p.date
      res.push({
        compteId: c.id,
        compte: `${c.nom}${c.derniers4 ? ` ··${c.derniers4}` : ''}`,
        typeCompte: c.type,
        titreId: ti.id,
        titre: ti.nom,
        symbole: ti.symbole,
        devise: ti.devise,
        date: p.date,
        quantite: p.quantite,
        valeurReleveCents: p.valeurCents,
        valeurCents: coteApres ? Math.round(p.quantite * coursCad! * 100) : (p.valeurCents ?? 0),
        coursCad,
        coursDate: cs[0]?.date ?? null,
        variationJour,
      })
    }
  }
  return res
}

export type LigneTitre = { titreId: string; titre: string; symbole: string | null; comptes: string[]; valeurCents: number; variationJour: number | null; part: number; cote: boolean }

export function ecranPlacements(t: BD, aujourdhui?: string) {
  const pos = positionsActuelles(t)
  const comptes = soldes(t).filter((x) => PLACEMENT.includes(x.type))
  const avecPositions = new Set(pos.map((p) => p.compteId))
  const totalPositions = pos.reduce((x, p) => x + p.valeurCents, 0)
  const parTitre = new Map<string, LigneTitre>()
  for (const p of pos) {
    const x = parTitre.get(p.titreId) ?? { titreId: p.titreId, titre: p.titre, symbole: p.symbole, comptes: [], valeurCents: 0, variationJour: p.variationJour, part: 0, cote: p.coursCad != null }
    x.valeurCents += p.valeurCents
    if (!x.comptes.includes(p.compte)) x.comptes.push(p.compte)
    parTitre.set(p.titreId, x)
  }
  const titres = [...parTitre.values()].sort((a, b) => b.valeurCents - a.valeurCents)
  // Total : comptes de placement à leur dernier solde (revalorisé s'il y a lieu).
  const total = comptes.reduce((x, c) => x + c.cents, 0)
  const base = totalPositions || total
  for (const x of titres) x.part = base ? x.valeurCents / base : 0
  const top5 = titres.slice(0, 5).reduce((x, y) => x + y.part, 0)
  const hier = pos.filter((p) => p.variationJour != null).reduce((x, p) => x + Math.round(p.valeurCents - p.valeurCents / (1 + p.variationJour!)), 0)
  // Un compte tout entier dans un seul titre (régime d'actions de l'employeur, par exemple) : un constat à part.
  const parCompte = new Map<string, PositionValorisee[]>()
  for (const p of pos) parCompte.set(p.compteId, [...(parCompte.get(p.compteId) ?? []), p])
  const unSeulTitre = [...parCompte.values()].flatMap((ps) => {
    const tot = ps.reduce((x, p) => x + p.valeurCents, 0)
    const top = [...ps].sort((a, b) => b.valeurCents - a.valeurCents)[0]
    return tot > 0 && top.valeurCents / tot >= 0.95 ? [{ compteId: top.compteId, compte: top.compte, titre: top.titre, symbole: top.symbole, valeurCents: tot, partTotal: base ? tot / base : 0 }] : []
  })
  const r = reconciliation(t, aujourdhui)
  return {
    unSeulTitre,
    total,
    totalPositions,
    hier: pos.some((p) => p.variationJour != null) ? hier : null,
    concentration: titres.length >= 5 ? top5 : null,
    reee: comptes.filter((c) => c.type === 'reee').reduce((x, c) => x + c.cents, 0),
    titres,
    comptesSansPositions: comptes.filter((c) => !avecPositions.has(c.compteId)),
    comptes,
    rendement: r ? { cents: r.vn.rendement, apports: r.vn.apports, periode: r.periode } : null,
  }
}
