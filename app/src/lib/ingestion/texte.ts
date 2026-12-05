// Outils de lecture communs : regrouper les mots en lignes, lire les montants et les dates des relevés.
import type { Ligne, Mot, Page } from './types'

/** Regroupe les mots d'une page en lignes (même hauteur à `tolerance` points près). Les filets de points sont retirés. */
export function lignesDePage(p: Page, tolerance = 2.5): Ligne[] {
  const mots = p.mots.filter((m) => m.t.trim() && !/^[._\-–—]{4,}$/.test(m.t)).sort((a, b) => a.y - b.y || a.x0 - b.x0)
  const lignes: Ligne[] = []
  let cour: Mot[] = []
  let ancre = -Infinity
  const fermer = () => {
    if (!cour.length) return
    const ms = cour.sort((a, b) => a.x0 - b.x0)
    lignes.push({ y: ancre, page: p.n, mots: ms, texte: ms.map((m) => m.t).join(' ') })
  }
  for (const m of mots) {
    if (m.y - ancre > tolerance) {
      fermer()
      cour = []
      ancre = m.y
    }
    cour.push(m)
  }
  fermer()
  return lignes
}

export const lignes = (pages: Page[], tolerance?: number) => pages.flatMap((p) => lignesDePage(p, tolerance))

/** Texte brut de tout le document (pour reconnaître le format). */
export const texteComplet = (pages: Page[]) => lignes(pages).map((l) => l.texte).join('\n')

// Montants ---------------------------------------------------------------------------------------------

export type Montant = { cents: number; x0: number; x1: number; texte: string }

const FR_TETE = /^[-+(]?\d{1,3}$/ // « 1 », « -266 », « (1 »
const FR_GROUPE = /^\d{3}$/
const FR_FIN = /^\d{3},\d{2}\)?$/ // « 234,56 », « 100,00) »
const FR_SEUL = /^[-+(]?\d{1,3},\d{2}\)?$/ // « 0,00 », « -500,00 », « (12,50) »

/** Lit un montant à la française : « 1 234,56 », « -1 000,00 », « (12,50) ». Renvoie des cents, ou null. */
export function centsFr(texte: string): number | null {
  const t = texte.replace(/[\s  $]/g, '')
  const m = /^([-+(]?)(\d{1,3}(?:\d{3})*),(\d{2})\)?$/.exec(t)
  if (!m) return null
  const v = Number(m[2]) * 100 + Number(m[3])
  return m[1] === '-' || m[1] === '(' ? -v : v
}

/** Lit un montant à l'anglaise : « 1,234.56 », « $987.65 », « 600.00- ». */
export function centsEn(texte: string): number | null {
  const m = /^\$?(-?)\$?(\d{1,3}(?:,\d{3})*|\d+)\.(\d{2})(-?)$/.exec(texte.trim())
  if (!m) return null
  const v = Number(m[2].replace(/,/g, '')) * 100 + Number(m[3])
  return m[1] === '-' || m[4] === '-' ? -v : v
}

/**
 * Montants à la française d'une ligne. Les milliers sont souvent des mots séparés (« 1 », « 234,56 ») :
 * on les recolle quand ils se touchent presque. `xMin` écarte la colonne Description.
 */
export function montantsFr(mots: Mot[], xMin = 0, ecartMax = 9): Montant[] {
  const res: Montant[] = []
  const ms = mots.filter((m) => m.x0 >= xMin)
  for (let i = 0; i < ms.length; i++) {
    const m = ms[i]
    if (FR_SEUL.test(m.t)) {
      res.push({ cents: centsFr(m.t)!, x0: m.x0, x1: m.x1, texte: m.t })
      continue
    }
    if (!FR_TETE.test(m.t)) continue
    // Tête de milliers : cherche « 000 » éventuels puis « 000,00 » collés.
    const morceaux = [m]
    let j = i + 1
    while (j < ms.length && ms[j].x0 - morceaux[morceaux.length - 1].x1 <= ecartMax && FR_GROUPE.test(ms[j].t)) morceaux.push(ms[j++])
    if (j < ms.length && ms[j].x0 - morceaux[morceaux.length - 1].x1 <= ecartMax && FR_FIN.test(ms[j].t)) {
      morceaux.push(ms[j])
      const texte = morceaux.map((x) => x.t).join(' ')
      const cents = centsFr(texte)
      if (cents != null) {
        res.push({ cents, x0: m.x0, x1: ms[j].x1, texte })
        i = j
      }
    }
  }
  return res
}

/** Range un montant dans la colonne dont le bord droit est le plus proche (colonnes alignées à droite). */
export function colonne<K extends string>(m: Montant, bords: Partial<Record<K, number>>, tolerance = 30): K | null {
  let meilleur: K | null = null
  let d = Infinity
  for (const [k, x] of Object.entries(bords) as [K, number | undefined][]) {
    if (x == null) continue
    const e = Math.abs(m.x1 - x)
    if (e < d) {
      d = e
      meilleur = k
    }
  }
  return d <= tolerance ? meilleur : null
}

// Dates --------------------------------------------------------------------------------------------------

const sansAccents = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** Mois à partir d'un nom ou d'une abréviation française (« OCT », « févr », « juillet »). */
export function moisFr(nom: string): number | null {
  const n = sansAccents(nom).replace(/\.$/, '')
  // « JUN » et « JUI » : abréviations de la Banque Nationale pour juin et juillet.
  if (n.startsWith('juin') || n === 'jun') return 6
  if (n.startsWith('jui') || n === 'jul') return 7
  const t: Record<string, number> = { jan: 1, fev: 2, mar: 3, avr: 4, mai: 5, aou: 8, sep: 9, oct: 10, nov: 11, dec: 12 }
  return t[n.slice(0, 3)] ?? null
}

export const iso = (a: number, m: number, j: number) => `${a}-${String(m).padStart(2, '0')}-${String(j).padStart(2, '0')}`

/** L'année d'une date sans année (« 26 OCT ») dans un relevé qui se termine à `fin` : décembre dans un relevé de janvier est l'année d'avant. */
export function avecAnnee(mois: number, jour: number, fin: string): string {
  const af = Number(fin.slice(0, 4))
  const mf = Number(fin.slice(5, 7))
  return iso(mois > mf ? af - 1 : af, mois, jour)
}

export function ajouterJours(d: string, n: number): string {
  const x = new Date(d + 'T12:00:00Z')
  x.setUTCDate(x.getUTCDate() + n)
  return x.toISOString().slice(0, 10)
}

export const ecartJours = (a: string, b: string) => Math.round((Date.parse(a + 'T12:00:00Z') - Date.parse(b + 'T12:00:00Z')) / 86_400_000)

/** Jours ouvrables (lundi à vendredi) entre deux dates, en valeur absolue. */
export function ecartJoursOuvrables(a: string, b: string): number {
  let [d, f] = a <= b ? [a, b] : [b, a]
  let n = 0
  while (d < f) {
    d = ajouterJours(d, 1)
    const j = new Date(d + 'T12:00:00Z').getUTCDay()
    if (j !== 0 && j !== 6) n++
  }
  return n
}

/** Garde les 4 derniers chiffres d'un numéro de compte (« 12-345-67 » → « 4567 »). */
export const quatreDerniers = (s: string) => s.replace(/\D/g, '').slice(-4)
