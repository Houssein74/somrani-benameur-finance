// Ce que le plan de redressement (Analyses › Plan, sur le moteur du simulateur) donne au détecteur « Plan de redressement ».
// La cible est la projection « avec vos mesures » de l'écran Plan (flux par mois de la première année pleine) ; le réel est
// le flux mesuré du dernier mois clos. Le plan commence quand le premier budget est fixé : sans budget, pas de plan, et
// le détecteur reste muet. Montants en cents.
import { asc } from 'drizzle-orm'
import type { BD } from '../db'
import * as s from '../db/schema'
import { operationsEntre } from '../analyses'
import { flux } from '../ledger/definitions'
import { construireBase } from '../simulateur/base'
import { lancer } from '../simulateur/moteur'
import { preReglages } from '../simulateur/scenarios'
import { finDeMois, moisDe, moisPlus } from './dates'

export type SuiviPlan = {
  /** Le dernier mois clos (AAAA-MM). */
  moisClos: string
  /** Flux visé et flux mesuré de ce mois. */
  cibleCents: number
  reelCents: number
  /** Cible mensuelle typique, pour juger un retard « de plus d'un mois de cible ». */
  cibleMensuelleCents: number
  /** Somme (réel − cible) depuis le début du plan ; négatif = en retard. */
  cumulEcartCents: number
}

/** Un retard ne compte qu'au-delà d'un mois de cible, et jamais sous 500 $ (une cible proche de 0 $ rendrait tout « en retard »). */
const RETARD_MIN = 50_000

export function planDeRedressement(bd: BD, aujourdhui: string): SuiviPlan | null {
  const premier = bd.select({ depuis: s.budget.depuis }).from(s.budget).orderBy(asc(s.budget.depuis)).limit(1).get()?.depuis
  if (!premier || premier > aujourdhui) return null
  const dernier = moisPlus(moisDe(aujourdhui), -1)
  // Le premier mois suivi est le premier mois complet après le premier budget.
  const debut = premier.endsWith('-01') ? moisDe(premier) : moisPlus(moisDe(premier), 1)
  if (debut > dernier) return null
  // Pas de relevé pour le dernier mois clos : on attend (le détecteur « Relevé manquant » s'en charge).
  const ops = operationsEntre(bd, `${debut}-01`, finDeMois(dernier))
  if (!ops.some((o) => moisDe(o.dateOperation) === dernier)) return null
  const b = construireBase(bd, aujourdhui)
  if (!b) return null
  const [mesures] = preReglages(b)
  const cible = Math.round(lancer(b.base, mesures.p).k.budgetAn1 * 100)
  // Hypothèses incomplètes (Patrimoine › Hypothèses) : pas de projection, pas de cible.
  if (!Number.isFinite(cible)) return null
  let cumul = 0
  let reel = 0
  for (let m = debut; m <= dernier; m = moisPlus(m, 1)) {
    const f = flux(ops.filter((o) => moisDe(o.dateOperation) === m))
    cumul += f - cible
    if (m === dernier) reel = f
  }
  return { moisClos: dernier, cibleCents: cible, reelCents: reel, cibleMensuelleCents: Math.max(Math.abs(cible), RETARD_MIN), cumulEcartCents: cumul }
}
