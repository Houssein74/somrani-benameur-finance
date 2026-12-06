// Un seul lien pour poser d'un coup ce que l'on sait déjà : quelques hypothèses du simulateur (fusionnées avec les
// vôtres, jamais remplacées en bloc), les conditions des dettes, les budgets, vos décisions sur les abonnements et
// des rappels datés. Le lien est du JSON en base64url ; il ne vit que dans un message, jamais dans le code.
// Rien n'est enregistré avant votre clic, et chaque écriture passe par le journal (donc annulable).
import type { BD } from './db'
import type { Qui } from './journal'
import { lireHypotheses, ecrireHypotheses, ROLES, type Hypotheses, type Role } from './simulateur/base'
import { appliquerDettes, comptesVises, verifierDettes, verifierHypotheses, type ConditionsDette } from './simulateur/hypotheses-io'
import { appliquerMesures, lireMesures, rapprocherMesures, type LienMesures } from './mesures'
import { ajouterRappel, rappelsOuverts, valider, type RappelSaisi } from './rappels/rappels'

type Partiel = Partial<Omit<Hypotheses, 'h' | 'd' | 'rentes'>> & { h?: Partial<Hypotheses['h']>; d?: Partial<Hypotheses['d']>; rentes?: Partial<Hypotheses['rentes']> }

export type LienPreRemplir = {
  hypotheses: Partiel | null
  dettes: ConditionsDette[]
  mesures: LienMesures | null
  rappels: RappelSaisi[]
}

const b64 = (x: unknown) => Buffer.from(JSON.stringify(x)).toString('base64url')

/** Lit et vérifie le lien ; une partie illisible lève une erreur qui dit laquelle. */
export function lirePreRemplir(v: string): LienPreRemplir {
  let brut: Record<string, unknown>
  try {
    brut = JSON.parse(Buffer.from(v, 'base64url').toString('utf8'))
  } catch {
    throw new Error('Ce lien est illisible.')
  }
  if (!brut || typeof brut !== 'object') throw new Error('Ce lien est illisible.')
  const hypotheses = brut.hypotheses && typeof brut.hypotheses === 'object' ? (brut.hypotheses as Partiel) : null
  if (hypotheses?.roles) for (const r of Object.values(hypotheses.roles)) if (!(r in ROLES)) throw new Error(`Rôle de revenu inconnu : ${r}`)
  const mesures = brut.budgets || brut.abonnements || brut.marchands ? lireMesures(b64({ budgets: brut.budgets, abonnements: brut.abonnements, marchands: brut.marchands })) : null
  const rappels = Array.isArray(brut.rappels)
    ? (brut.rappels as { titre?: string; date?: string; montant?: number | null; note?: string | null }[]).map((r) => {
        const x: RappelSaisi = { titre: String(r.titre ?? ''), date: String(r.date ?? ''), montantCents: r.montant != null ? Math.round(Number(r.montant) * 100) : null, note: r.note ?? null }
        const err = valider(x)
        if (err) throw new Error(`Rappel « ${x.titre} » : ${err}`)
        return x
      })
    : []
  return { hypotheses, dettes: verifierDettes(brut.dettes), mesures, rappels }
}

/** Les hypothèses actuelles avec le lien par-dessus : objets fusionnés, rôles ajoutés, listes remplacées. */
export function fusionner(avant: Hypotheses, p: Partiel | null): Hypotheses {
  if (!p) return avant
  return verifierHypotheses({
    ...avant,
    ...p,
    h: { ...avant.h, ...p.h },
    d: { ...avant.d, ...p.d },
    rentes: { ...avant.rentes, ...p.rentes },
    roles: { ...avant.roles, ...p.roles },
    rolesDettes: { ...avant.rolesDettes, ...p.rolesDettes },
  })
}

/** Ce que le lien changerait, pour l'aperçu. */
export function apercu(bd: BD, l: LienPreRemplir) {
  const avant = lireHypotheses(bd)
  const apres = fusionner(avant, l.hypotheses)
  const champs: { nom: string; avant: string; apres: string }[] = []
  const voir = (nom: string, a: unknown, b: unknown) => {
    const x = JSON.stringify(a ?? null)
    const y = JSON.stringify(b ?? null)
    if (x !== y) champs.push({ nom, avant: a == null || a === '' ? '—' : typeof a === 'object' ? x : String(a), apres: typeof b === 'object' ? y : String(b) })
  }
  if (l.hypotheses) {
    for (const k of Object.keys(l.hypotheses.h ?? {})) voir(`${apres.h.nom} : ${k}`, (avant.h as Record<string, unknown>)[k], (apres.h as Record<string, unknown>)[k])
    for (const k of Object.keys(l.hypotheses.d ?? {})) voir(`${apres.d.nom} : ${k}`, (avant.d as Record<string, unknown>)[k], (apres.d as Record<string, unknown>)[k])
    for (const k of Object.keys(l.hypotheses.rentes ?? {})) voir(`Rentes : ${k}`, (avant.rentes as Record<string, unknown>)[k], (apres.rentes as Record<string, unknown>)[k])
    for (const [k, r] of Object.entries(l.hypotheses.roles ?? {})) voir(`Rôle de « ${k} »`, avant.roles[k] ? ROLES[avant.roles[k]] : null, ROLES[r as Role])
    for (const k of Object.keys(l.hypotheses).filter((x) => !['h', 'd', 'rentes', 'roles', 'rolesDettes'].includes(x))) voir(k, (avant as Record<string, unknown>)[k], (apres as Record<string, unknown>)[k])
  }
  const ouverts = rappelsOuverts(bd)
  return {
    champs,
    dettes: comptesVises(bd, l.dettes),
    mesures: l.mesures ? rapprocherMesures(bd, l.mesures) : null,
    rappels: l.rappels.map((r) => ({ r, deja: ouverts.some((o) => o.titre === r.titre && o.date === r.date) })),
  }
}

/** Enregistre tout ; rend le nombre de choses posées. */
export function appliquerPreRemplir(bd: BD, l: LienPreRemplir, qui: Qui): number {
  let n = 0
  if (l.hypotheses) {
    const a = apercu(bd, l)
    if (a.champs.length) {
      ecrireHypotheses(bd, fusionner(lireHypotheses(bd), l.hypotheses), qui, 'Hypothèses complétées par un lien')
      n += a.champs.length
    }
  }
  n += appliquerDettes(bd, l.dettes, qui).length
  if (l.mesures) n += appliquerMesures(bd, l.mesures, qui)
  const ouverts = rappelsOuverts(bd)
  for (const r of l.rappels)
    if (!ouverts.some((o) => o.titre === r.titre && o.date === r.date)) {
      ajouterRappel(bd, r, qui)
      n++
    }
  return n
}
