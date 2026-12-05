// Cours de clôture et taux de change, chaque soir à 18 h (heure de Montréal), les jours de semaine :
// Twelve Data pour les titres américains (clé gratuite saisie dans l'app, 8 titres par minute au plus),
// Banque du Canada pour USD/CAD (sans clé). Puis les comptes de placement sont revalorisés : le solde du dernier relevé
// plus l'écart de valeur des titres cotés depuis. Rien n'est envoyé : on ne demande que des symboles publics.
import fs from 'node:fs'
import path from 'node:path'
import { and, desc, eq, inArray, like } from 'drizzle-orm'
import type { BD } from '../db'
import { bd as base, dossierDonnees } from '../db'
import * as s from '../db/schema'
import { positionsActuelles } from './placements'

const fichierCle = () => path.join(dossierDonnees(), 'secrets', 'twelvedata.json')

export function lireCleCours(): string | null {
  try {
    const v = JSON.parse(fs.readFileSync(fichierCle(), 'utf8')) as { cle?: unknown }
    return typeof v.cle === 'string' && v.cle ? v.cle : null
  } catch {
    return null
  }
}
export function enregistrerCleCours(cle: string) {
  const c = cle.trim()
  if (!/^[A-Za-z0-9]{16,64}$/.test(c)) throw new Error('Cette clé n’a pas la forme d’une clé Twelve Data (lettres et chiffres).')
  const f = fichierCle()
  fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 })
  fs.writeFileSync(f, JSON.stringify({ cle: c, le: new Date().toISOString() }), { mode: 0o600 })
}
export const effacerCleCours = () => fs.rmSync(fichierCle(), { force: true })

type Recuperer = (url: string) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>
export type EtatCours = { quand: string; ok: boolean; message: string; titres: number }

const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** USD/CAD de la Banque du Canada, quelques jours (pour avoir hier et avant-hier). */
export async function mettreAJourChange(t: BD, recuperer: Recuperer = fetch): Promise<number> {
  const r = await recuperer('https://www.bankofcanada.ca/valet/observations/FXUSDCAD/json?recent=5')
  if (!r.ok) throw new Error(`Banque du Canada : réponse ${r.status}`)
  const j = (await r.json()) as { observations?: { d: string; FXUSDCAD?: { v: string } }[] }
  let n = 0
  for (const o of j.observations ?? []) {
    const taux = Number(o.FXUSDCAD?.v)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(o.d) || !(taux > 0)) continue
    t.insert(s.change).values({ date: o.d, paire: 'USDCAD', taux }).onConflictDoUpdate({ target: [s.change.date, s.change.paire], set: { taux } }).run()
    n++
  }
  return n
}

/** Les deux dernières clôtures d'un titre coté. */
async function coursDe(cle: string, titre: typeof s.titre.$inferSelect, recuperer: Recuperer): Promise<{ date: string; cloture: number }[]> {
  const p = new URLSearchParams({ symbol: titre.symbole!, interval: '1day', outputsize: '2', apikey: cle })
  if (titre.bourse && ['NASDAQ', 'NYSE', 'AMEX', 'ARCA', 'BATS'].includes(titre.bourse)) p.set('exchange', titre.bourse)
  const r = await recuperer(`https://api.twelvedata.com/time_series?${p}`)
  const j = (await r.json()) as { status?: string; message?: string; code?: number; values?: { datetime: string; close: string }[] }
  if (j.status === 'error' || !j.values) throw new Error(j.code === 401 ? 'clé Twelve Data refusée' : j.code === 429 ? 'trop de demandes à la minute' : (j.message ?? 'réponse vide'))
  return j.values.map((v) => ({ date: v.datetime.slice(0, 10), cloture: Number(v.close) })).filter((v) => v.cloture > 0)
}

/** Met à jour les cours des titres détenus, le change, puis revalorise les comptes. */
export async function mettreAJourCours(t: BD = base(), o: { recuperer?: Recuperer; pause?: number } = {}): Promise<EtatCours> {
  const recuperer = o.recuperer ?? fetch
  const quand = new Date().toISOString()
  const erreurs: string[] = []
  try {
    await mettreAJourChange(t, recuperer)
  } catch (e) {
    erreurs.push(e instanceof Error ? e.message : 'change indisponible')
  }
  const cle = lireCleCours()
  const detenus = [...new Set(positionsActuelles(t).map((p) => p.titreId))]
  const titres = detenus.length ? t.select().from(s.titre).where(and(inArray(s.titre.id, detenus), eq(s.titre.source, 'twelvedata'))).all() : []
  let n = 0
  if (titres.length && !cle) erreurs.push('aucune clé Twelve Data : valeurs des derniers relevés')
  if (cle)
    for (let i = 0; i < titres.length; i++) {
      // Forfait gratuit : 8 demandes par minute.
      if (i && i % 8 === 0) await attendre(o.pause ?? 61_000)
      try {
        for (const c of await coursDe(cle, titres[i], recuperer)) t.insert(s.cours).values({ titreId: titres[i].id, date: c.date, cloture: c.cloture }).onConflictDoUpdate({ target: [s.cours.titreId, s.cours.date], set: { cloture: c.cloture } }).run()
        n++
      } catch (e) {
        erreurs.push(`${titres[i].symbole} : ${e instanceof Error ? e.message : 'erreur'}`)
        if (/refusée/.test(String(e))) break
      }
    }
  revaloriser(t)
  const etat: EtatCours = { quand, ok: !erreurs.length, message: erreurs.length ? erreurs.slice(0, 4).join(' · ') : `${n} titre${n > 1 ? 's' : ''} à jour`, titres: n }
  t.insert(s.parametre).values({ cle: 'cours.dernier', valeur: etat }).onConflictDoUpdate({ target: s.parametre.cle, set: { valeur: etat } }).run()
  return etat
}

export const PREFIXE_REVALORISATION = 'cours:'

/**
 * Revalorise chaque compte de placement : solde du dernier relevé + Σ (valeur au cours du jour − valeur au relevé) des
 * titres cotés. Le solde ainsi daté porte « cours:<date> » comme document ; seul le plus récent est gardé par compte.
 */
export function revaloriser(t: BD) {
  const pos = positionsActuelles(t)
  const parCompte = new Map<string, typeof pos>()
  for (const p of pos) parCompte.set(p.compteId, [...(parCompte.get(p.compteId) ?? []), p])
  for (const [compteId, ps] of parCompte) {
    const date = ps[0].date
    const releve = t.select().from(s.solde).where(and(eq(s.solde.compteId, compteId), eq(s.solde.date, date))).get()
    const cotes = ps.filter((p) => p.coursCad != null && p.valeurReleveCents != null && p.coursDate && p.coursDate > date)
    if (!releve || !cotes.length) continue
    const jour = cotes.map((p) => p.coursDate!).sort().pop()!
    const delta = cotes.reduce((x, p) => x + (p.valeurCents - p.valeurReleveCents!), 0)
    t.transaction((tx) => {
      tx.delete(s.solde).where(and(eq(s.solde.compteId, compteId), like(s.solde.documentId, `${PREFIXE_REVALORISATION}%`))).run()
      tx.insert(s.solde)
        .values({ compteId, date: jour, soldeCents: releve.soldeCents + delta, documentId: `${PREFIXE_REVALORISATION}${jour}` })
        .onConflictDoNothing()
        .run()
    })
  }
}

export const etatCours = (t: BD = base()) => (t.select().from(s.parametre).where(eq(s.parametre.cle, 'cours.dernier')).get()?.valeur as EtatCours | undefined) ?? null

// Planificateur : toutes les 15 minutes, on regarde s'il est 18 h passées un jour de semaine et si c'est déjà fait.
const g = globalThis as unknown as { __boussoleCours?: NodeJS.Timeout }

function heureMontreal(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false, weekday: 'short' }).formatToParts(d).map((x) => [x.type, x.value]))
  return { jour: `${p.year}-${p.month}-${p.day}`, heure: Number(p.hour) % 24, semaine: !['Sat', 'Sun'].includes(p.weekday) }
}

export function demarrerCours() {
  if (g.__boussoleCours) return
  const verifier = async () => {
    const m = heureMontreal()
    if (!m.semaine || m.heure < 18) return
    const dernier = etatCours()
    if (dernier && heureMontreal(new Date(dernier.quand)).jour === m.jour) return
    if (!positionsActuelles(base()).length) return
    try {
      await mettreAJourCours()
    } catch (e) {
      console.warn('[boussole] cours :', e instanceof Error ? e.message : e)
    }
  }
  g.__boussoleCours = setInterval(() => void verifier(), 15 * 60_000)
  g.__boussoleCours.unref?.()
}

export const derniersChanges = (t: BD) => t.select().from(s.change).where(eq(s.change.paire, 'USDCAD')).orderBy(desc(s.change.date)).limit(2).all()
