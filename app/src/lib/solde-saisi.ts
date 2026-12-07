import { and, desc, eq, isNull } from 'drizzle-orm'
import type { BD } from './db'
import * as s from './db/schema'

/**
 * Le dernier « Solde dû connu » entré à la main dans Réglages › Comptes (sans relevé), pour le remontrer dans le
 * formulaire : montant dû en cents (positif, 0 pour un prêt remboursé) et sa date. Aucun : null.
 */
export function soldeSaisi(t: BD, compteId: string): { duCents: number; date: string } | null {
  const r = t.select().from(s.solde).where(and(eq(s.solde.compteId, compteId), isNull(s.solde.documentId))).orderBy(desc(s.solde.date)).limit(1).get()
  return r ? { duCents: Math.abs(r.soldeCents), date: r.date } : null
}
