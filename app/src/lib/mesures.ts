// Vos mesures reçues par lien : des budgets (catégorie, montant, au mois ou sur 12 mois) et des décisions sur des
// abonnements (nom du service → à annuler, à bloquer, annulé). Rien n'est enregistré avant votre clic ; le simulateur
// les lit ensuite pour son scénario « Vos mesures ». Le lien est du JSON en base64url, sans chiffre dans le code.
import { and, eq, inArray, isNull } from 'drizzle-orm'
import type { BD } from './db'
import * as s from './db/schema'
import type { Qui } from './journal'
import { abonnements, decider, STATUT_LIBELLE, type Statut } from './abonnements'
import { enregistrerBudget } from './analyses'
import { choisirCategorie } from './ia/categoriser'
import { estDepense } from './ledger/definitions'

export type LienMesures = {
  budgets: { categorie: string; montant: number; periode: 'mois' | 'an' }[]
  abonnements: { nom: string; statut: Exclude<Statut, 'actif'> }[]
  /** Un marchand (bout de son nom) et sa catégorie : la règle du marchand, comme dans « Classer ». */
  marchands: { nom: string; categorie: string }[]
}

const comparable = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const STATUTS = ['a_annuler', 'a_bloquer', 'annule'] as const

/** Le lien décodé et vérifié, ou null s'il est illisible. */
export function lireMesures(v: string): LienMesures | null {
  try {
    const x = JSON.parse(Buffer.from(v, 'base64url').toString('utf8')) as Partial<LienMesures>
    const budgets = (x.budgets ?? []).filter((b) => b && typeof b.categorie === 'string' && Number.isFinite(b.montant) && b.montant > 0 && (b.periode === 'mois' || b.periode === 'an'))
    const abos = (x.abonnements ?? []).filter((a) => a && typeof a.nom === 'string' && comparable(a.nom) && (STATUTS as readonly string[]).includes(a.statut))
    const marchands = (x.marchands ?? []).filter((m) => m && typeof m.nom === 'string' && comparable(m.nom).length >= 3 && typeof m.categorie === 'string')
    if (!budgets.length && !abos.length && !marchands.length) return null
    return { budgets, abonnements: abos, marchands }
  } catch {
    return null
  }
}

export type MesuresRapprochees = {
  budgets: { categorieId: string; nom: string; montantCents: number; periode: 'mois' | 'an'; avant: { montantCents: number; periode: string } | null }[]
  abonnements: { nom: string; statut: Exclude<Statut, 'actif'>; trouves: { marchandId: string; nom: string; avant: Statut | null; parAnCents: number }[] }[]
  marchands: { nom: string; categorieId: string; categorie: string; trouves: { marchandId: string; nom: string; avant: string | null; n: number; cents: number }[] }[]
}

/** Ce que le lien changerait : chaque budget avec celui d'avant, chaque service avec les marchands qu'il désigne. */
export function rapprocherMesures(bd: BD, m: LienMesures): MesuresRapprochees {
  const cats = new Map(bd.select().from(s.categorie).where(eq(s.categorie.actif, true)).all().filter((c) => estDepense(c.nature)).map((c) => [c.id, c]))
  const budgets = m.budgets.flatMap((b) => {
    const c = cats.get(b.categorie)
    if (!c) return []
    const avant = bd.select().from(s.budget).where(eq(s.budget.categorieId, c.id)).get()
    return [{ categorieId: c.id, nom: c.nom, montantCents: Math.round(b.montant * 100), periode: b.periode, avant: avant ? { montantCents: avant.montantCents, periode: avant.periode } : null }]
  })
  const liste = abonnements(bd)
  const decisions = new Map(bd.select().from(s.abonnement).all().map((a) => [a.marchandId, a.statut]))
  const marchands = bd.select().from(s.marchand).all()
  const abos = m.abonnements.map((a) => {
    const cle = comparable(a.nom)
    // D'abord les abonnements repérés ; sinon tout marchand dont le nom contient le service (prélèvement irrégulier).
    let trouves = liste.filter((x) => comparable(x.nom).includes(cle)).map((x) => ({ marchandId: x.marchandId, nom: x.nom, avant: decisions.get(x.marchandId) ?? null, parAnCents: x.parMoisCents * 12 }))
    if (!trouves.length) trouves = marchands.filter((x) => comparable(x.nom).includes(cle)).map((x) => ({ marchandId: x.id, nom: x.nom, avant: decisions.get(x.id) ?? null, parAnCents: 0 }))
    return { nom: a.nom, statut: a.statut, trouves }
  })
  const toutes = new Map(bd.select().from(s.categorie).where(eq(s.categorie.actif, true)).all().map((c) => [c.id, c]))
  const marchandsVises = (m.marchands ?? []).flatMap((x) => {
    const c = toutes.get(x.categorie)
    if (!c) return []
    const cle = comparable(x.nom)
    const trouves = marchands
      .filter((y) => comparable(y.nom).includes(cle))
      .map((y) => {
        const ops = bd.select({ c: s.operation.montantCents }).from(s.operation).where(and(eq(s.operation.marchandId, y.id), eq(s.operation.statut, 'actif'))).all()
        return { marchandId: y.id, nom: y.nom, avant: y.categorieDefaut, n: ops.length, cents: ops.reduce((a, o) => a + o.c, 0) }
      })
    return [{ nom: x.nom, categorieId: c.id, categorie: c.nom, trouves }]
  })
  return { budgets, abonnements: abos, marchands: marchandsVises }
}

/** Enregistre les budgets et les décisions (par le journal). Rend le nombre de changements. */
export function appliquerMesures(bd: BD, m: LienMesures, qui: Qui): number {
  const r = rapprocherMesures(bd, m)
  let n = 0
  bd.transaction((t) => {
    for (const b of r.budgets) {
      if (b.avant && b.avant.montantCents === b.montantCents && b.avant.periode === b.periode) continue
      enregistrerBudget(t as unknown as BD, { categorieId: b.categorieId, periode: b.periode, montantCents: b.montantCents }, qui)
      n++
    }
    for (const x of r.marchands)
      for (const y of x.trouves) {
        if (y.avant === x.categorieId && bd.select().from(s.operation).where(and(eq(s.operation.marchandId, y.marchandId), eq(s.operation.statut, 'actif'), isNull(s.operation.categorieId))).all().length === 0) continue
        choisirCategorie(t as unknown as BD, y.marchandId, x.categorieId, qui)
        n++
      }
    for (const a of r.abonnements)
      for (const x of a.trouves) {
        if (x.avant === a.statut) continue
        decider(t as unknown as BD, { marchandId: x.marchandId, statut: a.statut, aLaMain: x.parAnCents === 0 }, qui)
        n++
      }
  })
  return n
}

/**
 * Ce que coûtent, sur la période mesurée, les abonnements que vous avez décidé d'arrêter, par catégorie (cents).
 * Le scénario « Vos mesures » les retire des catégories sans budget (un budget fixe déjà le plafond).
 */
export function economiesAbonnements(bd: BD, ops: { marchandId?: string | null; categorieId?: string | null; montantCents: number; nature?: string | null }[]): Map<string, number> {
  const arretes = bd.select().from(s.abonnement).where(inArray(s.abonnement.statut, [...STATUTS])).all()
  const ids = new Set(arretes.map((a) => a.marchandId))
  const r = new Map<string, number>()
  for (const o of ops) {
    if (!o.marchandId || !ids.has(o.marchandId) || o.montantCents >= 0 || !estDepense(o.nature as never)) continue
    const cat = o.categorieId ?? 'sans-categorie'
    r.set(cat, (r.get(cat) ?? 0) - o.montantCents)
  }
  return r
}

export const libelleStatut = (x: Statut) => STATUT_LIBELLE[x]
