// Dernière visite de chaque membre, pour Réglages › Accès. Le type d'appareil vient du navigateur, rien de plus.
import { eq } from 'drizzle-orm'
import type { BD } from './db'
import * as s from './db/schema'

export function appareilDe(ua: string | null | undefined): string | null {
  if (!ua) return null
  if (/iPhone/i.test(ua)) return 'iPhone'
  if (/iPad/i.test(ua)) return 'iPad'
  if (/Android/i.test(ua)) return 'Android'
  if (/Windows/i.test(ua)) return 'Windows'
  if (/Macintosh|Mac OS X/i.test(ua)) return 'Mac'
  if (/Linux/i.test(ua)) return 'Linux'
  return null
}

/** Note la visite (au plus une écriture par minute et par membre). Ne lève jamais d'erreur. */
export function noterVisite(bd: BD, membreId: string, ua: string | null | undefined, maintenant = new Date()) {
  try {
    const avant = bd.select().from(s.accesMembre).where(eq(s.accesMembre.membreId, membreId)).get()
    const appareil = appareilDe(ua)
    if (avant && maintenant.getTime() - Date.parse(avant.vuLe) < 60_000 && avant.appareil === appareil) return
    const v = { vuLe: maintenant.toISOString(), appareil }
    bd.insert(s.accesMembre).values({ membreId, ...v }).onConflictDoUpdate({ target: s.accesMembre.membreId, set: v }).run()
  } catch (e) {
    console.error('[acces] visite non notée :', e)
  }
}

export const visites = (bd: BD) => new Map(bd.select().from(s.accesMembre).all().map((v) => [v.membreId, v]))
