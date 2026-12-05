// Scénarios du simulateur : les préréglages (tirés de la base) et ceux que vous enregistrez. Un scénario enregistré
// garde ses leviers ET la base du jour (décision du 4 déc.), avec la version du moteur et ses chiffres clés.
import { desc, eq } from 'drizzle-orm'
import type { BD } from '../db'
import * as s from '../db/schema'
import { creer, supprimer, type Qui } from '../journal'
import { calendrier, chiffresCles, simuler, VERSION_MOTEUR, type Base, type Params } from './moteur'
import type { BaseConstruite } from './base'

export type Leviers = Params & { sansBoni?: boolean }
export type Scenario = { id: string; nom: string; p: Leviers; enregistre?: boolean; creeLe?: string }

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x))

/** Les préréglages, comme ceux du 29 nov. : vos mesures, rien ne change, chalet vendu, retraite à 60 ans. */
export function preReglages(b: BaseConstruite): Scenario[] {
  const cal = calendrier(b.base)
  const mesures = clone(b.params)
  const rien: Leviers = { ...clone(mesures), cibles: Object.fromEntries(b.base.depenses.map((d) => [d.id, d.base])), reeeStop: false, autresEco: 0, fusion: false, chaletVendu: false, bncdVente: false, surplus: 'dettes', pretsParMarge: [] }
  return [
    { id: 'mesures', nom: 'Vos mesures', p: mesures },
    { id: 'rien', nom: 'Rien ne change', p: rien },
    ...(b.base.dettes.chalet > 0 || mesures.chaletPrix > 0 ? [{ id: 'chalet-vendu', nom: `Mesures + chalet vendu en ${mesures.venteAn}`, p: { ...clone(mesures), chaletVendu: true } }] : []),
    { id: 'retraite-60', nom: 'Retraite à 60 ans', p: { ...clone(mesures), hAge: 60, dDep: Math.min(mesures.dDep, cal.anNaissanceH + 60) } },
  ]
}

export function scenariosEnregistres(t: BD): Scenario[] {
  return t
    .select()
    .from(s.scenario)
    .orderBy(desc(s.scenario.creeLe))
    .all()
    .map((x) => ({ id: x.id, nom: x.nom, p: x.leviers as Leviers, enregistre: true, creeLe: x.creeLe }))
}

/** Les leviers d'un lien (« ?tauxTeu=4.1&renDuree=3 ») : seulement des leviers connus, du même type que ceux de départ. */
export function leviersDuLien(depart: Leviers, q: Record<string, string | string[] | undefined>): Leviers {
  const p = clone(depart) as unknown as Record<string, unknown>
  for (const [k, v] of Object.entries(q)) {
    if (typeof v !== 'string' || !(k in p) || k === 'cibles' || k === 'pretsParMarge') continue
    const avant = p[k]
    if (typeof avant === 'number' && Number.isFinite(Number(v))) p[k] = Number(v)
    else if (typeof avant === 'boolean') p[k] = v === 'true' || v === '1'
    else if (typeof avant === 'string' && v.length < 20) p[k] = v
  }
  return p as unknown as Leviers
}

export function enregistrerScenario(t: BD, base: Base, nom: string, leviers: Leviers, qui: Qui) {
  const propre = nom.trim().slice(0, 60)
  if (!propre) throw new Error('Donnez un nom au scénario.')
  const { sansBoni, ...p } = leviers
  const moteur: Params = sansBoni ? { ...p, autresEco: p.autresEco + (base.revenus.boni * p.boni) / 100 / 12 } : p
  const S = simuler(base, moteur)
  const id = `scenario-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  creer(t, 'scenario', { id, nom: propre, leviers, hypotheses: base, versionMoteur: VERSION_MOTEUR, resultats: chiffresCles(S), creePar: qui, creeLe: new Date().toISOString() }, qui, `Scénario enregistré : ${propre}`)
  return id
}

export function retirerScenario(t: BD, id: string, qui: Qui) {
  const x = t.select().from(s.scenario).where(eq(s.scenario.id, id)).get()
  if (x) supprimer(t, 'scenario', id, qui, `Scénario retiré : ${x.nom}`)
}
