// Le planificateur d'« Aujourd'hui », dans le même processus que l'app : les détecteurs tournent chaque matin à 6 h
// (heure de Montréal), Claude rédige les phrases des éléments affichés, puis, entre 8 h et 21 h, une notification part
// vers Home Assistant quand un élément urgent apparaît. Une erreur ici ne doit jamais arrêter l'app.
import { eq, inArray } from 'drizzle-orm'
import { bd as base, modeDemo, type BD } from '../db'
import * as s from '../db/schema'
import { envoyer } from '../rappels/webhook'
import { aujourdhuiLocal, heureLocale } from './dates'
import { aujourdhui, type Jour } from './moteur'
import { rediger } from './redaction'

/** Envoie une notification sans montant si un élément affiché a l'urgence voulue et n'a pas encore été notifié. */
export async function notifierUrgents(bd: BD, j: Jour, envoi?: typeof fetch): Promise<{ envoye: boolean; raison?: string }> {
  const candidats = j.affiches.filter((e) => e.note.urgence >= j.reglages.notifUrgence).map((e) => e.id)
  if (!candidats.length) return { envoye: false, raison: 'Aucun élément urgent.' }
  const deja = new Set(bd.select().from(s.detection).where(inArray(s.detection.id, candidats)).all().filter((d) => d.notifieLe).map((d) => d.id))
  const nouveaux = candidats.filter((id) => !deja.has(id))
  if (!nouveaux.length) return { envoye: false, raison: 'Déjà notifié.' }
  const n = j.affiches.length
  const r = await envoyer({ titre: 'Boussole', message: `Boussole : ${n} élément${n > 1 ? 's' : ''} aujourd’hui`, nombre: n, urgents: candidats.length }, envoi)
  if (!r.ok) return { envoye: false, raison: r.raison }
  const maintenant = new Date().toISOString()
  bd.update(s.detection).set({ notifieLe: j.aujourdhui }).where(inArray(s.detection.id, nouveaux)).run()
  for (const id of nouveaux.filter((x) => x.startsWith('echeance:rappel:'))) {
    bd.update(s.rappel).set({ envoyeWebhook: maintenant }).where(eq(s.rappel.id, id.slice('echeance:rappel:'.length))).run()
  }
  return { envoye: true }
}

const CLE_DERNIER = 'aujourdhui.derniere_execution'

export async function tic(bd: BD = base(), maintenant = new Date()) {
  const date = aujourdhuiLocal(maintenant)
  const h = heureLocale(maintenant)
  if (h < 6) return
  const dernier = bd.select().from(s.parametre).where(eq(s.parametre.cle, CLE_DERNIER)).get()?.valeur as string | undefined
  let j: Jour | null = null
  if (dernier !== date) {
    j = aujourdhui(bd, date)
    bd.insert(s.parametre).values({ cle: CLE_DERNIER, valeur: date }).onConflictDoUpdate({ target: s.parametre.cle, set: { valeur: date } }).run()
    console.log(`[aujourdhui] détecteurs du ${date} : ${j.affiches.length} élément(s) affiché(s), ${j.horsDesCinq.length + j.sousLeSeuil.length} autre(s)${j.erreurs.length ? `, ${j.erreurs.length} détecteur(s) en échec` : ''}`)
    await rediger(bd, j.affiches)
  }
  if (h >= 8 && h < 21 && !modeDemo()) {
    const r = await notifierUrgents(bd, j ?? aujourdhui(bd, date))
    if (r.envoye) console.log('[aujourdhui] notification envoyée à Home Assistant')
  }
}

const g = globalThis as unknown as { __boussolePlanif?: NodeJS.Timeout }

export function demarrerPlanificateur() {
  if (g.__boussolePlanif) return
  const tourner = () =>
    tic().catch((e) => console.error('[aujourdhui] le planificateur a échoué (il réessaiera dans 10 minutes) :', e instanceof Error ? e.message : e))
  setTimeout(tourner, 30_000).unref()
  g.__boussolePlanif = setInterval(tourner, 10 * 60_000)
  g.__boussolePlanif.unref()
}
