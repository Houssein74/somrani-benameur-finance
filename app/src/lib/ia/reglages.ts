// Réglages de la lecture par Claude, dans la table parametre : modèle et plafond mensuel.
import { eq, gte, sql } from 'drizzle-orm'
import type { BD } from '../db'
import * as s from '../db/schema'

export const MODELES = {
  'claude-sonnet-5-5': { nom: 'Claude Sonnet 5.5', note: 'Recommandé : lit bien les relevés compliqués.', entree: 2, sortie: 10 },
  'claude-haiku-5-5': { nom: 'Claude Haiku 5.5', note: 'Bien moins cher, un peu moins sûr sur les tableaux denses.', entree: 0.1, sortie: 0.5 },
} as const // $ US par million de jetons (Haiku : jusqu'à 100 000 jetons d'entrée)
export type Modele = keyof typeof MODELES
export const MODELE_DEFAUT: Modele = 'claude-sonnet-5-5'
export const PLAFOND_DEFAUT = 20 // $ US par mois

function lire<T>(bd: BD, cle: string, defaut: T): T {
  const r = bd.select().from(s.parametre).where(eq(s.parametre.cle, cle)).get()
  return (r?.valeur as T | undefined) ?? defaut
}
function ecrire(bd: BD, cle: string, valeur: unknown) {
  bd.insert(s.parametre).values({ cle, valeur }).onConflictDoUpdate({ target: s.parametre.cle, set: { valeur } }).run()
}

export const modele = (bd: BD): Modele => {
  const m = lire<string>(bd, 'claude.modele', MODELE_DEFAUT)
  return m in MODELES ? (m as Modele) : MODELE_DEFAUT
}
export const plafond = (bd: BD) => lire<number>(bd, 'claude.plafond', PLAFOND_DEFAUT)
export const choisirModele = (bd: BD, m: Modele) => ecrire(bd, 'claude.modele', m)
export const choisirPlafond = (bd: BD, dollars: number) => ecrire(bd, 'claude.plafond', dollars)

/** Coût en millionièmes de dollar US. */
export function cout(m: string, entree: number, sortie: number): number {
  const p = MODELES[m as Modele] ?? MODELES[MODELE_DEFAUT]
  return Math.round(entree * p.entree + sortie * p.sortie)
}

/** Dépense du mois en cours, en dollars US. */
export function depenseDuMois(bd: BD, maintenant = new Date()): number {
  const debut = new Date(Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth(), 1)).toISOString()
  const r = bd.select({ t: sql<number>`coalesce(sum(${s.appelIa.coutMicro}), 0)` }).from(s.appelIa).where(gte(s.appelIa.quand, debut)).get()
  return (r?.t ?? 0) / 1_000_000
}
