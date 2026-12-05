// Rejeu d'Aujourd'hui : les détecteurs rejoués lundi par lundi sur les 52 dernières semaines, comme si l'app avait
// existé. Chaque lundi travaille sur une copie de la base en mémoire qui ne garde que ce qu'on savait ce jour-là :
// un relevé n'existe que 3 jours après la fin de sa période, une opération qu'à sa date, une décision sur un
// abonnement qu'à partir de son jour. La vraie base n'est jamais modifiée. Les états (affichages, nouveauté) passent
// d'une semaine à l'autre comme si vous aviez regardé l'écran chaque lundi, sans jamais cliquer « C'est fait ».
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import fs from 'node:fs'
import path from 'node:path'
import { dossierDonnees, etatBase, type BD } from '../db'
import * as schema from '../db/schema'
import { moisDe, moisPlus, plusJours } from './dates'
import { evaluer, lireReglages, reglagesDetecteurs, type Detection, type Element, type Jour } from './moteur'
import { montantChange } from './score'

export type LigneRejeu = { id: string; detecteur: string; genre: string; titre: string; score: number; date: string | null }
export type SemaineRejeu = { lundi: string; affiches: LigneRejeu[]; justeSous: LigneRejeu[]; erreurs: string[] }
export type CritereBudget = { cle: string; titre: string; vuLe: string | null }
export type CritereEcheance = { cle: string; titre: string; date: string; lundisAttendus: string[]; lundisManques: string[] }
export type RapportRejeu = {
  genereLe: string
  du: string
  au: string
  semaines: SemaineRejeu[]
  budgets: CritereBudget[]
  echeances: CritereEcheance[]
  dureeMs: number
}

const ligne = (e: Element): LigneRejeu => ({ id: e.id, detecteur: e.c.detecteur, genre: e.c.genre, titre: e.c.titre, score: Math.round(e.note.score * 100) / 100, date: e.c.date ?? null })

/** Le lundi de la semaine d'une date (la date elle-même si c'est un lundi). */
export function lundiDe(d: string): string {
  const j = new Date(`${d}T12:00:00Z`).getUTCDay() // 0 dimanche
  return plusJours(d, -((j + 6) % 7))
}

/** Une copie de la base telle qu'elle était le soir d'un lundi. */
export function copieAu(image: Buffer, lundi: string): { sqlite: Database.Database; bd: BD } {
  const sqlite = new Database(image)
  sqlite.pragma('foreign_keys = OFF')
  const connu = plusJours(lundi, -3)
  sqlite.exec('begin')
  const docsFuturs = `select id from document where periode_fin is not null and periode_fin > '${connu}'`
  sqlite.prepare(`delete from operation where date_operation > ? or document_id in (${docsFuturs})`).run(lundi)
  sqlite.prepare(`delete from solde where date > ? or document_id in (${docsFuturs})`).run(lundi)
  sqlite.prepare('delete from abonnement where depuis > ?').run(lundi)
  sqlite.prepare('delete from detection').run()
  sqlite.exec('commit')
  return { sqlite, bd: drizzle(sqlite, { schema }) as unknown as BD }
}

/** Ce que l'écran aurait retenu après l'affichage d'un lundi (même règle que moteur.retenir, en mémoire). */
export function avancer(etats: Map<string, Detection>, j: Jour): Map<string, Detection> {
  const suivant = new Map(etats)
  for (const e of j.affiches) {
    const a = etats.get(e.id)
    const repart = montantChange(a?.montantVuCents, e.c.montantCents)
    suivant.set(e.id, {
      ...(a ?? ({} as Detection)),
      id: e.id,
      detecteur: e.c.detecteur,
      cle: e.c.cle,
      statut: 'ouvert',
      vueLe: j.aujourdhui,
      nbAffichages: (repart ? 0 : (a?.nbAffichages ?? 0)) + 1,
      montantVuCents: e.c.montantCents ?? null,
    })
  }
  return suivant
}

export function rejouer(source: Database.Database, aujourdhui: string, semaines = 52): RapportRejeu {
  const t0 = Date.now()
  const image = source.serialize()
  // Une base en mode WAL se sérialise avec l'en-tête WAL (octets 18 et 19 à 2) : une copie en mémoire ne peut pas
  // s'ouvrir ainsi. On la remet en journal classique.
  image[18] = 1
  image[19] = 1
  const bdSource = drizzle(source, { schema }) as unknown as BD
  const reglages = lireReglages(bdSource)
  const detecteurs = reglagesDetecteurs(bdSource)
  const dernier = lundiDe(aujourdhui)
  const lundis = Array.from({ length: semaines }, (_, i) => plusJours(dernier, -7 * (semaines - 1 - i)))
  let etats = new Map<string, Detection>()
  const res: SemaineRejeu[] = []
  const vus = new Map<string, { titre: string; date: string | null; detecteur: string; lundis: Set<string>; premier: string }>()
  for (const lundi of lundis) {
    const c = copieAu(image, lundi)
    try {
      const j = evaluer(c.bd, lundi, { etats, reglages, detecteurs })
      etats = avancer(etats, j)
      for (const e of j.affiches) {
        const v = vus.get(e.id) ?? { titre: e.c.titre, date: e.c.date ?? null, detecteur: e.c.detecteur, lundis: new Set<string>(), premier: lundi }
        v.lundis.add(lundi)
        vus.set(e.id, v)
      }
      // Les échéances sous le seuil comptent aussi pour le critère : on note qu'elles existaient.
      for (const e of [...j.horsDesCinq, ...j.sousLeSeuil].filter((x) => x.c.genre === 'echeance' && x.c.date)) {
        if (!vus.has(e.id)) vus.set(e.id, { titre: e.c.titre, date: e.c.date!, detecteur: e.c.detecteur, lundis: new Set(), premier: lundi })
      }
      res.push({ lundi, affiches: j.affiches.map(ligne), justeSous: [...j.horsDesCinq, ...j.sousLeSeuil].slice(0, 3).map(ligne), erreurs: j.erreurs.map((x) => `${x.detecteur} : ${x.message}`) })
    } finally {
      c.sqlite.close()
    }
  }
  // Critère 1 : tout budget dépassé de plus de 50 % sur un mois clos apparaît (au moins un lundi dans les 5 semaines
  // qui suivent la fin du mois et l'arrivée de ses relevés).
  const budgets: CritereBudget[] = []
  const finale = evaluer(bdSource, aujourdhui, { etats: new Map(), reglages, detecteurs })
  const toutesSemaines = new Map(res.map((x) => [x.lundi, x]))
  const moisCouverts = new Set(lundis.map((l) => moisPlus(moisDe(l), -1)))
  const vusBudget = [...vus.entries()].filter(([id]) => id.startsWith('budget_mois_clos:'))
  for (const [id, v] of vusBudget) budgets.push({ cle: id, titre: v.titre, vuLe: [...v.lundis][0] ?? null })
  // Les dépassements de plus de 50 % que le rejeu aurait dû montrer mais n'a jamais affichés.
  for (const e of [...finale.affiches, ...finale.horsDesCinq, ...finale.sousLeSeuil]) {
    if (e.c.detecteur !== 'budget_mois_clos' || !e.c.plancher || vus.get(e.id)?.lundis.size) continue
    const m = e.c.cle.split(':').pop()!
    if (moisCouverts.has(m)) budgets.push({ cle: e.id, titre: e.c.titre, vuLe: null })
  }
  // Critère 2 : toute échéance apparaît chaque lundi de J-14 jusqu'à sa date (ou au dernier lundi rejoué).
  const echeances: CritereEcheance[] = []
  for (const [id, v] of vus) {
    if (!v.date || !(id.startsWith('echeance:') || id.startsWith('facture_impayee:') || id.startsWith('releve_manquant:releve'))) continue
    const attendus = lundis.filter((l) => l >= plusJours(v.date!, -14) && l <= v.date! && l >= v.premier)
    if (!attendus.length) continue
    echeances.push({ cle: id, titre: v.titre, date: v.date, lundisAttendus: attendus, lundisManques: attendus.filter((l) => !toutesSemaines.get(l)?.affiches.some((a) => a.id === id)) })
  }
  echeances.sort((a, b) => a.date.localeCompare(b.date))
  return { genereLe: new Date().toISOString(), du: lundis[0], au: dernier, semaines: res, budgets, echeances, dureeMs: Date.now() - t0 }
}

// Le dernier rapport est gardé dans /data/rejeu/aujourdhui.json, pour ne pas le recalculer à chaque visite.
const fichier = () => path.join(dossierDonnees(), 'rejeu', 'aujourdhui.json')

export function dernierRapport(): RapportRejeu | null {
  try {
    return JSON.parse(fs.readFileSync(fichier(), 'utf8')) as RapportRejeu
  } catch {
    return null
  }
}

export function rejouerEtGarder(aujourdhui: string): RapportRejeu {
  const r = rejouer(etatBase().sqlite, aujourdhui)
  fs.mkdirSync(path.dirname(fichier()), { recursive: true })
  fs.writeFileSync(fichier(), JSON.stringify(r))
  return r
}

