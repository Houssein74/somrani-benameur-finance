// Vue d'ensemble à 360° : les 12 derniers mois complets, ce que la famille possède et ce qu'elle doit.
// Tout passe par les règles comptables (ledger/definitions) : mêmes revenus, dépenses et flux que partout ailleurs.
import { and, desc, eq, gte, inArray, lt, lte, sql } from 'drizzle-orm'
import { bd as base, type BD } from './db'
import * as s from './db/schema'
import { COMPTES_DU_FLUX, estDepense, estRevenu, flux, mois, pont, revenusDepenses, type LignePont, type OpComptable } from './ledger/definitions'

export const TYPES_DETTE = ['hypotheque', 'pret', 'marge', 'carte'] as const
export const TYPES_AVOIR = ['cheques', 'celi', 'reer', 'reee', 'cri', 'courtage', 'rente'] as const
export const NOM_TYPE: Record<string, string> = {
  cheques: 'Comptes chèques', carte: 'Cartes de crédit', marge: 'Marges de crédit', hypotheque: 'Hypothèques', pret: 'Prêts',
  cri: 'CRI', reer: 'REER', reee: 'REEE', celi: 'CELI', courtage: 'Courtage', rente: 'Rentes',
}

/** Le mois d'après (AAAA-MM). */
export const moisSuivant = (m: string, n = 1) => {
  const [a, mm] = m.split('-').map(Number)
  const d = new Date(Date.UTC(a, mm - 1 + n, 1))
  return d.toISOString().slice(0, 7)
}

/**
 * Les 12 mois montrés : ils finissent au dernier mois complet des relevés. Le mois en cours (aujourd'hui) n'est jamais
 * complet ; un mois plus ancien l'est dès qu'une opération est datée après lui.
 */
export function periode(t: BD = base(), aujourdhui = new Date().toISOString().slice(0, 10)): { debut: string; fin: string; mois: string[] } | null {
  const r = t.select({ m: sql<string | null>`max(${s.operation.dateOperation})` }).from(s.operation).where(eq(s.operation.statut, 'actif')).get()
  if (!r?.m) return null
  let fin = r.m.slice(0, 7)
  if (fin >= aujourdhui.slice(0, 7)) fin = moisSuivant(aujourdhui.slice(0, 7), -1)
  const debut = moisSuivant(fin, -11)
  return { debut, fin, mois: Array.from({ length: 12 }, (_, i) => moisSuivant(debut, i)) }
}

type Op = OpComptable & { categorie: string | null; categorieNom: string | null }

function operations(t: BD, debut: string, fin: string): Op[] {
  return t
    .select({
      dateOperation: s.operation.dateOperation,
      montantCents: s.operation.montantCents,
      nature: s.operation.nature,
      statut: s.operation.statut,
      typeCompte: s.compte.type,
      categorieId: s.operation.categorieId,
      categorie: s.operation.categorieId,
      categorieNom: s.categorie.nom,
    })
    .from(s.operation)
    .innerJoin(s.compte, eq(s.compte.id, s.operation.compteId))
    .leftJoin(s.categorie, eq(s.categorie.id, s.operation.categorieId))
    .where(and(gte(s.operation.dateOperation, `${debut}-01`), lte(s.operation.dateOperation, `${fin}-31`), eq(s.operation.statut, 'actif')))
    .all() as Op[]
}

export type Mois = { mois: string; revenus: number; depenses: number; resultat: number; flux: number }
export type Poste = { id: string; nom: string; cents: number; part: number }
export type Solde = { compteId: string; nom: string; type: string; institution: string; derniers4: string | null; cents: number; date: string; taux: number | null }
export type Bien = { id: string; nom: string; cents: number; date: string; source: string }

/** Les postes d'un côté (revenus ou dépenses), du plus gros au plus petit ; les petits sont regroupés sous « Autres ». */
function postes(ops: Op[], garde: (o: Op) => boolean, signe: 1 | -1, max = 8): Poste[] {
  const par = new Map<string, { nom: string; cents: number }>()
  for (const o of ops.filter(garde)) {
    const id = o.categorie ?? 'sans-categorie'
    const p = par.get(id) ?? { nom: o.categorieNom ?? 'À classer', cents: 0 }
    p.cents += signe * o.montantCents
    par.set(id, p)
  }
  const tous = [...par.entries()].map(([id, p]) => ({ id, ...p })).filter((p) => p.cents > 0).sort((a, b) => b.cents - a.cents)
  const total = tous.reduce((x, p) => x + p.cents, 0) || 1
  const gardes = tous.slice(0, max)
  const reste = tous.slice(max)
  if (reste.length) gardes.push({ id: 'autres', nom: `${reste.length} autres postes`, cents: reste.reduce((x, p) => x + p.cents, 0) })
  return gardes.map((p) => ({ ...p, part: p.cents / total }))
}

/** Le dernier solde connu de chaque compte actif. */
export function soldes(t: BD = base()): Solde[] {
  const cs = t.select({ c: s.compte, d: s.dette }).from(s.compte).leftJoin(s.dette, eq(s.dette.compteId, s.compte.id)).where(eq(s.compte.actif, true)).all()
  const res: Solde[] = []
  for (const { c, d } of cs) {
    const so = t.select().from(s.solde).where(eq(s.solde.compteId, c.id)).orderBy(desc(s.solde.date)).limit(1).get()
    if (!so) continue
    res.push({ compteId: c.id, nom: c.nom, type: c.type, institution: c.institution, derniers4: c.derniers4, cents: so.soldeCents, date: so.date, taux: d?.taux ?? null })
  }
  return res
}

/** La dernière évaluation de chaque bien actif. */
export function evaluations(t: BD = base()): Bien[] {
  const bs = t.select().from(s.bien).where(eq(s.bien.actif, true)).all()
  const res: Bien[] = []
  for (const b of bs) {
    const e = t.select().from(s.evaluation).where(eq(s.evaluation.bienId, b.id)).orderBy(desc(s.evaluation.date)).limit(1).get()
    if (e) res.push({ id: b.id, nom: b.nom, cents: e.valeurCents, date: e.date, source: e.source })
  }
  return res
}

export type Variation = { compteId: string; nom: string; type: string; derniers4: string | null; avant: number | null; apres: number | null }

/**
 * Où le flux a laissé sa trace : le solde de chaque compte chèques, carte et marge la veille du premier mois, puis à la
 * fin du dernier (dernier solde connu à ces dates). Une marge ou une carte est négative : plus de dette, solde plus bas.
 */
export function variations(t: BD, debut: string, fin: string): Variation[] {
  const cs = t.select().from(s.compte).where(inArray(s.compte.type, [...COMPTES_DU_FLUX])).all()
  const res: Variation[] = []
  for (const c of cs) {
    const solde = (cond: ReturnType<typeof lt>) => t.select().from(s.solde).where(and(eq(s.solde.compteId, c.id), cond)).orderBy(desc(s.solde.date)).limit(1).get()?.soldeCents ?? null
    const avant = solde(lt(s.solde.date, `${debut}-01`))
    const apres = solde(lte(s.solde.date, `${fin}-31`))
    if (avant == null && apres == null) continue
    if (avant === apres && !c.actif) continue
    res.push({ compteId: c.id, nom: c.nom, type: c.type, derniers4: c.derniers4, avant, apres })
  }
  return res.sort((a, b) => Math.abs((b.apres ?? 0) - (b.avant ?? 0)) - Math.abs((a.apres ?? 0) - (a.avant ?? 0)))
}

export type Ensemble = {
  periode: { debut: string; fin: string; mois: string[] }
  total: { revenus: number; depenses: number; resultat: number; flux: number; interets: number }
  parMois: Mois[]
  /** Du résultat au flux, ligne par ligne. */
  pont: { cle: LignePont; cents: number }[]
  variations: Variation[]
  depenses: Poste[]
  revenus: Poste[]
  avoirs: Solde[]
  dettes: Solde[]
  biens: Bien[]
  valeurNette: { avoirs: number; immobilier: number; dettes: number; nette: number }
  interetsEstimes: boolean
}

export function ensemble(t: BD = base(), aujourdhui?: string): Ensemble | null {
  const p = periode(t, aujourdhui)
  if (!p) return null
  const ops = operations(t, p.debut, p.fin)
  const parMois: Mois[] = p.mois.map((m) => {
    const du = ops.filter((o) => mois(o.dateOperation) === m)
    return { mois: m, ...revenusDepenses(du), flux: flux(du) }
  })
  const rd = revenusDepenses(ops)
  const interets = -ops.filter((o) => o.nature === 'interets').reduce((x, o) => x + o.montantCents, 0)
  const interetsEstimes =
    (t.select({ n: sql<number>`count(*)` }).from(s.operation).where(and(eq(s.operation.regleId, 'estimation'), gte(s.operation.dateOperation, `${p.debut}-01`))).get()?.n ?? 0) > 0
  const tous = soldes(t)
  const dettes = tous.filter((x) => (TYPES_DETTE as readonly string[]).includes(x.type) && x.cents !== 0).sort((a, b) => a.cents - b.cents)
  const avoirs = tous.filter((x) => (TYPES_AVOIR as readonly string[]).includes(x.type) && x.cents !== 0).sort((a, b) => b.cents - a.cents)
  const biens = evaluations(t)
  const totalAvoirs = avoirs.reduce((x, a) => x + a.cents, 0)
  const immobilier = biens.reduce((x, b) => x + b.cents, 0)
  const totalDettes = dettes.reduce((x, d) => x - d.cents, 0)
  return {
    periode: p,
    total: { ...rd, flux: flux(ops), interets },
    parMois,
    pont: pont(ops),
    variations: variations(t, p.debut, p.fin),
    depenses: postes(ops, (o) => estDepense(o.nature) || o.nature === 'remboursement', -1),
    revenus: postes(ops, (o) => estRevenu(o.nature), 1, 6),
    avoirs,
    dettes,
    biens,
    valeurNette: { avoirs: totalAvoirs, immobilier, dettes: totalDettes, nette: totalAvoirs + immobilier - totalDettes },
    interetsEstimes,
  }
}
