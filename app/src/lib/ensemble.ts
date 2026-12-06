// Vue d'ensemble à 360° : les 12 derniers mois complets, ce que la famille possède et ce qu'elle doit.
// Tout passe par les règles comptables (ledger/definitions) : mêmes revenus, dépenses et flux que partout ailleurs.
import { and, asc, desc, eq, gt, gte, inArray, lt, lte, sql } from 'drizzle-orm'
import { bd as base, type BD } from './db'
import * as s from './db/schema'
import { couverture, type CouvertureMois } from './couverture'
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
export type Periode = {
  debut: string
  fin: string
  mois: string[]
  /** Pour chaque mois : complet, incomplet (un relevé du flux manque) ou vide (aucun relevé). */
  couverture: CouvertureMois[]
  /** Nombre de mois qui ont au moins un relevé : c'est par lui qu'on divise une moyenne, jamais par 12. */
  moisMesures: number
}

export function periode(t: BD = base(), aujourdhui = new Date().toISOString().slice(0, 10)): Periode | null {
  const r = t.select({ m: sql<string | null>`max(${s.operation.dateOperation})` }).from(s.operation).where(eq(s.operation.statut, 'actif')).get()
  if (!r?.m) return null
  let fin = r.m.slice(0, 7)
  if (fin >= aujourdhui.slice(0, 7)) fin = moisSuivant(aujourdhui.slice(0, 7), -1)
  const debut = moisSuivant(fin, -11)
  const mois = Array.from({ length: 12 }, (_, i) => moisSuivant(debut, i))
  const c = couverture(t, mois, aujourdhui)
  return { debut, fin, mois, couverture: c, moisMesures: c.filter((x) => x.etat !== 'vide').length }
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

export type Variation = {
  compteId: string
  nom: string
  type: string
  derniers4: string | null
  avant: number | null
  apres: number | null
  /** Paiements reçus sur la période (carte) : une carte payée à chaque paie n'accumule pas de dette. */
  paiements: number
  /** Découverts couverts automatiquement par la marge (compte chèques lié). */
  couvertures: number
}

/** Somme des opérations actives d'un compte dont la date (d'inscription, sinon d'opération) est dans ]de, a]. */
function mouvements(t: BD, compteId: string, de: string, a: string): number {
  const d = sql`coalesce(${s.operation.dateInscription}, ${s.operation.dateOperation})`
  return (
    t
      .select({ v: sql<number>`coalesce(sum(${s.operation.montantCents}), 0)` })
      .from(s.operation)
      .where(and(eq(s.operation.compteId, compteId), eq(s.operation.statut, 'actif'), sql`${d} > ${de}`, sql`${d} <= ${a}`))
      .get()?.v ?? 0
  )
}

/**
 * Solde d'un compte au soir d'une date : le solde de relevé connu le plus proche (avant de préférence, sinon après),
 * ajusté des opérations entre les deux. Un relevé se ferme le 25 : sans cet ajustement, la fin du mois serait manquée.
 */
export function soldeAu(t: BD, compteId: string, date: string): number | null {
  const avant = t.select().from(s.solde).where(and(eq(s.solde.compteId, compteId), lte(s.solde.date, date))).orderBy(desc(s.solde.date)).limit(1).get()
  if (avant) return avant.soldeCents + mouvements(t, compteId, avant.date, date)
  const apres = t.select().from(s.solde).where(and(eq(s.solde.compteId, compteId), gt(s.solde.date, date))).orderBy(asc(s.solde.date)).limit(1).get()
  if (apres) return apres.soldeCents - mouvements(t, compteId, date, apres.date)
  return null
}

export const veille = (mois: string) => {
  const d = new Date(`${mois}-01T12:00:00Z`)
  d.setUTCDate(0)
  return d.toISOString().slice(0, 10)
}
export const finDuMois = (mois: string) => {
  const d = new Date(`${mois}-01T12:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + 1, 0)
  return d.toISOString().slice(0, 10)
}

/**
 * Où le flux a laissé sa trace : le solde de chaque compte chèques, carte et marge la veille du premier mois, puis le
 * dernier jour du dernier, mesuré à ces dates exactes. Une marge ou une carte est négative : plus de dette, solde plus bas.
 */
export function variations(t: BD, debut: string, fin: string): Variation[] {
  const cs = t.select().from(s.compte).where(inArray(s.compte.type, [...COMPTES_DU_FLUX])).all()
  const de = veille(debut)
  const a = finDuMois(fin)
  const res: Variation[] = []
  for (const c of cs) {
    const avant = soldeAu(t, c.id, de)
    const apres = soldeAu(t, c.id, a)
    if (avant == null && apres == null) continue
    if (avant === apres && !c.actif) continue
    const compter = (quoi: ReturnType<typeof eq>) =>
      t
        .select({ n: sql<number>`count(*)` })
        .from(s.operation)
        .where(and(eq(s.operation.compteId, c.id), eq(s.operation.statut, 'actif'), gt(s.operation.montantCents, 0), quoi, gte(s.operation.dateOperation, `${debut}-01`), lte(s.operation.dateOperation, a)))
        .get()?.n ?? 0
    res.push({
      compteId: c.id,
      nom: c.nom,
      type: c.type,
      derniers4: c.derniers4,
      avant,
      apres,
      paiements: c.type === 'carte' ? compter(eq(s.operation.nature, 'transfert')) : 0,
      couvertures: c.type === 'cheques' ? compter(eq(s.operation.categorieId, 'avance-marge')) : 0,
    })
  }
  return res.sort((x, y) => Math.abs((y.apres ?? 0) - (y.avant ?? 0)) - Math.abs((x.apres ?? 0) - (x.avant ?? 0)))
}

export type Ensemble = {
  periode: Periode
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
