// Le chalet devant l'impôt : les frais Airbnb reconstitués à partir de son rapport CSV, puis une estimation de l'impôt
// sur le revenu net locatif (usage locatif et taux marginal entrés dans l'app). Airbnb verse net de ses frais : sans son
// rapport, les revenus du chalet sont sous-estimés d'autant, et ses frais n'apparaissent nulle part.
// Du rapport, on ne garde que le code de réservation, la date et les montants : jamais le nom du voyageur ni l'annonce.
import Papa from 'papaparse'
import { eq } from 'drizzle-orm'
import type { BD } from './db'
import * as s from './db/schema'
import { creer, modifier, type Qui } from './journal'

export type ReservationAirbnb = { code: string; date: string; netCents: number; fraisCents: number; brutCents: number }
export type RapportAirbnb = { importeLe: string; lignes: ReservationAirbnb[] }

const CLE_RAPPORT = 'rapport-airbnb'
const CLE_TAUX = 'taux-marginal'

const norm = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** « 1,234.56 », « 1 234,56 $ », « -12.30 » → cents. */
export function centsDe(v: unknown): number | null {
  let t = String(v ?? '').replace(/[\s  $]/g, '').replace(/[A-Z]{3}$/i, '')
  if (!t) return null
  if (t.includes(',') && t.includes('.')) t = t.replace(/,/g, '')
  else if (t.includes(',')) t = t.replace(',', '.')
  const n = Number(t)
  return Number.isFinite(n) ? Math.round(n * 100) : null
}

/** « 03/15/2026 » (anglais), « 15/03/2026 » (français), « 2026-03-15 » → AAAA-MM-JJ. */
function dateDe(v: string, francais: boolean): string | null {
  const t = v.trim()
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(t)
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t)
  if (!m) return null
  let [a, b] = [Number(m[1]), Number(m[2])]
  // Le rapport anglais met le mois d'abord ; le français, le jour. Un nombre au-delà de 12 tranche.
  if (a > 12) [a, b] = [b, a]
  else if (francais && b <= 12) [a, b] = [b, a]
  if (a < 1 || a > 12 || b < 1 || b > 31) return null
  return `${m[3]}-${String(a).padStart(2, '0')}-${String(b).padStart(2, '0')}`
}

/** Lit le rapport des transactions d'Airbnb (CSV, anglais ou français). Rend les réservations, ou une erreur claire. */
export function lireRapportAirbnb(texte: string): ReservationAirbnb[] {
  const r = Papa.parse<Record<string, string>>(String(texte).replace(/^﻿/, ''), { header: true, skipEmptyLines: true })
  const entetes = r.meta.fields ?? []
  const trouve = (...mots: string[]) => entetes.find((h) => mots.some((m) => norm(h) === m)) ?? entetes.find((h) => mots.some((m) => norm(h).includes(m)))
  const cType = trouve('type')
  const cCode = trouve('confirmation code', 'code de confirmation', 'confirmation')
  const cDate = trouve('date')
  const cMontant = trouve('amount', 'montant')
  const cFrais = trouve('service fee', 'frais de service')
  const cBrut = trouve('gross earnings', 'revenus bruts', 'gains bruts')
  if (!cType || !cDate || !cMontant || !cFrais) throw new Error('Ce fichier ne ressemble pas au rapport des transactions d’Airbnb (colonnes Type, Date, Montant et Frais de service attendues).')
  const francais = entetes.some((h) => /montant|frais/i.test(norm(h)))
  const lignes: ReservationAirbnb[] = []
  for (const x of r.data) {
    const type = norm(String(x[cType] ?? ''))
    if (!type.startsWith('reservation')) continue
    const date = dateDe(x[cDate] ?? '', francais)
    const net = centsDe(x[cMontant])
    const frais = Math.abs(centsDe(x[cFrais]) ?? 0)
    if (!date || net == null) continue
    const brut = cBrut ? centsDe(x[cBrut]) : null
    lignes.push({ code: (cCode ? x[cCode] : '')?.trim() || `${date}|${net}`, date, netCents: net, fraisCents: frais, brutCents: brut ?? net + frais })
  }
  if (!lignes.length) throw new Error('Aucune réservation dans ce rapport.')
  return lignes
}

export function rapportAirbnb(t: BD): RapportAirbnb | null {
  const r = t.select().from(s.parametre).where(eq(s.parametre.cle, CLE_RAPPORT)).get()
  if (!r) return null
  try {
    return (typeof r.valeur === "string" ? JSON.parse(r.valeur) : r.valeur) as RapportAirbnb
  } catch {
    return null
  }
}

/** Ajoute un rapport : les réservations déjà connues (même code) sont remplacées, les autres gardées. Rend le nombre lu. */
export function enregistrerRapportAirbnb(t: BD, lignes: ReservationAirbnb[], qui: Qui, aujourdhui = new Date().toISOString().slice(0, 10)): number {
  const avant = rapportAirbnb(t)?.lignes ?? []
  const codes = new Set(lignes.map((l) => l.code))
  const toutes = [...avant.filter((l) => !codes.has(l.code)), ...lignes].sort((a, b) => a.date.localeCompare(b.date))
  const valeur: RapportAirbnb = { importeLe: aujourdhui, lignes: toutes }
  const resume = `Rapport Airbnb : ${lignes.length} réservation${lignes.length > 1 ? 's' : ''}`
  if (t.select().from(s.parametre).where(eq(s.parametre.cle, CLE_RAPPORT)).get()) modifier(t, 'parametre', CLE_RAPPORT, { valeur }, qui, resume)
  else creer(t, 'parametre', { cle: CLE_RAPPORT, valeur }, qui, resume)
  return lignes.length
}

/** Les frais Airbnb d'une période (dates comprises), et ce que le rapport couvre. */
export function fraisAirbnb(t: BD, de: string, a: string) {
  const r = rapportAirbnb(t)
  if (!r?.lignes.length) return null
  const dans = r.lignes.filter((l) => l.date >= de && l.date <= a)
  return {
    fraisCents: dans.reduce((x, l) => x + l.fraisCents, 0),
    brutCents: dans.reduce((x, l) => x + l.brutCents, 0),
    n: dans.length,
    couvre: { de: r.lignes[0].date, a: r.lignes[r.lignes.length - 1].date },
    importeLe: r.importeLe,
  }
}

/** Le taux marginal d'impôt (fédéral et Québec ensemble), en %, entré dans l'app. */
export function tauxMarginal(t: BD): number | null {
  const r = t.select().from(s.parametre).where(eq(s.parametre.cle, CLE_TAUX)).get()
  const v = r ? Number(r.valeur) : NaN
  return Number.isFinite(v) && v > 0 && v < 100 ? v : null
}

export function enregistrerImpotBien(t: BD, v: { bienId: string; usagePct: number | null; tauxMarginal: number | null }, qui: Qui) {
  if (v.usagePct != null) {
    if (!(v.usagePct >= 0 && v.usagePct <= 100)) throw new Error('L’usage locatif va de 0 à 100 %.')
    const b = t.select().from(s.bien).where(eq(s.bien.id, v.bienId)).get()
    if (!b) throw new Error('Bien inconnu.')
    modifier(t, 'bien', v.bienId, { usageLocatifPct: Math.round(v.usagePct) }, qui, `Usage locatif du ${b.nom.toLowerCase()} : ${Math.round(v.usagePct)} %`)
  }
  if (v.tauxMarginal != null) {
    if (!(v.tauxMarginal > 0 && v.tauxMarginal < 100)) throw new Error('Le taux marginal va de 0 à 100 %.')
    const valeur = v.tauxMarginal
    const resume = `Taux marginal d’impôt : ${String(valeur).replace('.', ',')} %`
    if (t.select().from(s.parametre).where(eq(s.parametre.cle, CLE_TAUX)).get()) modifier(t, 'parametre', CLE_TAUX, { valeur }, qui, resume)
    else creer(t, 'parametre', { cle: CLE_TAUX, valeur }, qui, resume)
  }
}

export type ImpotBien = {
  usagePct: number | null
  taux: number | null
  revenus: number
  depenses: number
  deductibles: number | null
  net: number | null
  /** Positif : impôt à payer ; négatif : impôt économisé sur vos autres revenus grâce à la perte. */
  impot: number | null
  declares: number
}

/**
 * L'impôt estimé sur un bien loué : revenus (bruts, frais de plateforme compris) moins les dépenses au prorata de l'usage
 * locatif, au taux marginal. Sans usage locatif ou sans taux, on dit ce qui manque au lieu d'inventer un chiffre.
 */
export function impotBien(t: BD, bienId: string, c: { totalRevenus: number; totalDepenses: number; totalDeclare: number }): ImpotBien {
  const b = t.select().from(s.bien).where(eq(s.bien.id, bienId)).get()
  const usagePct = b && b.usageLocatifPct > 0 ? b.usageLocatifPct : b && b.proRataLocatif > 0 ? 100 : null
  const taux = tauxMarginal(t)
  const deductibles = usagePct != null ? Math.round((c.totalDepenses * usagePct) / 100) : null
  const net = deductibles != null ? c.totalRevenus - deductibles : null
  const impot = net != null && taux != null ? Math.round((net * taux) / 100) : null
  return { usagePct, taux, revenus: c.totalRevenus, depenses: c.totalDepenses, deductibles, net, impot, declares: usagePct != null ? Math.round((c.totalDeclare * usagePct) / 100) : c.totalDeclare }
}
