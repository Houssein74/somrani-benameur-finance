// Trésorerie 90 jours : ce qui va entrer et sortir, semaine par semaine, et le solde de la marge qui en suit.
// Chaque ligne dit sa source : série de revenus, abonnement, paiement de prêt, frais annuel d'un bien, boni ou
// unités d'actions de vos hypothèses, et le rythme habituel des dépenses (médiane par semaine).
import { desc, eq, isNotNull } from 'drizzle-orm'
import type { BD } from './db'
import * as s from './db/schema'
import { fraisDuBien, operationsEntre, paiementsProposes, revenusAttendus } from './analyses'
import { abonnements, dernierJour } from './abonnements'
import { COMPTES_DU_FLUX } from './ledger/definitions'
import { lireHypotheses } from './simulateur/base'

export type Source = 'revenu' | 'abonnement' | 'pret' | 'frais' | 'boni' | 'rythme'
export type Prevu = { date: string; nom: string; cents: number; source: Source; note?: string }
export type Semaine = { debut: string; entrees: number; sorties: number; marge: number }
export type Tresorerie = { depart: string; fin: string; prevus: Prevu[]; semaines: Semaine[]; margeDepart: number; margeDepartDate: string | null; rythme: number; pointBas: Semaine | null }

const plusJours = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
const plusMois = (d: string, n: number) => {
  const [a, m, j] = d.split('-').map(Number)
  const x = new Date(Date.UTC(a, m - 1 + n, 1))
  const dernier = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate()
  return `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(j, dernier)).padStart(2, '0')}`
}
const mediane = (xs: number[]) => {
  if (!xs.length) return 0
  const v = [...xs].sort((a, b) => a - b)
  const m = Math.floor(v.length / 2)
  return v.length % 2 ? v[m] : Math.round((v[m - 1] + v[m]) / 2)
}
const normaliser = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** Répète une date au pas donné jusqu'à la fin, à partir de la première échéance après le départ. */
function echeances(prochain: string, pas: (d: string) => string, depart: string, fin: string) {
  const res: string[] = []
  let d = prochain
  for (let i = 0; i < 200 && d <= fin; i++, d = pas(d)) if (d > depart) res.push(d)
  return res
}

export function tresorerie(t: BD, jours = 90, aujourdhui?: string): Tresorerie | null {
  const depart = aujourdhui ?? dernierJour(t)
  if (!depart) return null
  const fin = plusJours(depart, jours)
  const prevus: Prevu[] = []
  // Revenus qui reviennent (paies, loyer, location) ; une série interrompue n'est pas prévue.
  for (const r of revenusAttendus(t, depart)) {
    if (r.statut === 'interrompu') continue
    const pas = r.frequence === 'aux deux semaines' ? (d: string) => plusJours(d, 14) : r.frequence === 'mensuel' ? (d: string) => plusMois(d, 1) : (d: string) => plusMois(d, 12)
    for (const d of echeances(r.prochain, pas, depart, fin)) prevus.push({ date: d, nom: r.nom, cents: r.montant, source: 'revenu', note: r.frequence })
  }
  // Abonnements encore actifs.
  const abos = abonnements(t).filter((a) => !a.arrete && a.statut !== 'annule' && a.prochain)
  for (const a of abos) for (const d of echeances(a.prochain, (x) => plusMois(x, a.frequence === 'mensuel' ? 1 : 12), depart, fin)) prevus.push({ date: d, nom: a.nom, cents: -a.montantCents, source: 'abonnement' })
  // Paiements des prêts : au jour du dernier paiement reconnu par son texte, sinon le 1er du mois.
  const prets = t.select({ c: s.compte, d: s.dette }).from(s.dette).innerJoin(s.compte, eq(s.compte.id, s.dette.compteId)).where(isNotNull(s.dette.paiementCents)).all()
  const recents = operationsEntre(t, plusJours(depart, -70), depart)
  for (const { c, d } of prets) {
    if (!d.paiementCents || !c.actif) continue
    const motif = d.motifPaiement ? normaliser(d.motifPaiement) : null
    const dernier = motif ? recents.filter((o) => o.montantCents < 0 && normaliser(o.description).includes(motif)).map((o) => o.dateOperation).sort().at(-1) : undefined
    const pas = d.frequence === 'aux_deux_semaines' ? (x: string) => plusJours(x, 14) : d.frequence === 'hebdomadaire' ? (x: string) => plusJours(x, 7) : (x: string) => plusMois(x, 1)
    const premier = dernier ? pas(dernier) : `${plusMois(depart, 1).slice(0, 8)}01`
    for (const x of echeances(premier, pas, depart, fin)) prevus.push({ date: x, nom: `Paiement : ${c.nom}`, cents: -d.paiementCents, source: 'pret', note: dernier ? undefined : 'jour supposé' })
  }
  // Frais annuels des biens (taxes, assurance…) : leurs paiements d'il y a un an reviennent.
  const biens = t.select().from(s.bien).all()
  for (const b of biens)
    for (const f of fraisDuBien(t, b.id).filter((x) => x.periode === 'an'))
      for (const p of paiementsProposes(t, f.id, depart).filter((x) => x.etat !== 'propose')) {
        const d = plusMois(p.date, 12)
        if (d > depart && d <= fin) prevus.push({ date: d, nom: `${f.nom} (${b.nom.toLowerCase()})`, cents: -p.cents, source: 'frais', note: 'payé il y a un an' })
      }
  // Boni et unités d'actions de vos hypothèses (montants nets).
  const h = lireHypotheses(t)
  for (const r of h.rsu) {
    const d = `${r.mois}-15`
    if (d > depart && d <= fin) prevus.push({ date: d, nom: 'Unités d’actions (net)', cents: Math.round(r.net * 100), source: 'boni', note: 'vos hypothèses' })
  }
  // Le boni : le plus gros dépôt de paie du mois du boni, s'il dépasse nettement une paie habituelle.
  const paies = operationsEntre(t, plusJours(depart, -400), depart).filter((o) => o.categorieId === 'paie' && o.montantCents > 0)
  const paieHabituelle = mediane(paies.map((o) => o.montantCents))
  const boni = paies.filter((o) => Number(o.dateOperation.slice(5, 7)) === h.moisBoni && o.montantCents > paieHabituelle * 1.5).sort((a, b) => b.montantCents - a.montantCents)[0]
  if (boni) {
    const d = plusMois(boni.dateOperation, 12)
    if (d > depart && d <= fin) prevus.push({ date: d, nom: 'Boni annuel (net, comme l’an dernier)', cents: boni.montantCents, source: 'boni', note: 'estimation' })
  }
  // Le rythme habituel des dépenses de vie : médiane par semaine sur 26 semaines, sans les abonnements ni les prêts.
  const marchandsAbo = new Set(abos.map((a) => a.marchandId))
  const vie = operationsEntre(t, plusJours(depart, -182), depart).filter(
    (o) => o.montantCents < 0 && o.nature === 'depense' && (COMPTES_DU_FLUX as readonly string[]).includes(o.typeCompte) && !(o.marchandId && marchandsAbo.has(o.marchandId)),
  )
  const parSemaine = new Map<number, number>()
  for (const o of vie) {
    const k = Math.floor((Date.parse(`${depart}T12:00:00Z`) - Date.parse(`${o.dateOperation}T12:00:00Z`)) / (7 * 86_400_000))
    parSemaine.set(k, (parSemaine.get(k) ?? 0) - o.montantCents)
  }
  // Seulement les semaines couvertes par les relevés (sinon des semaines vides tirent la médiane vers zéro).
  const premier = vie.map((o) => o.dateOperation).sort()[0]
  const couvertes = premier ? Math.min(26, Math.max(1, Math.floor((Date.parse(`${depart}T12:00:00Z`) - Date.parse(`${premier}T12:00:00Z`)) / (7 * 86_400_000)))) : 0
  const rythme = mediane(Array.from({ length: couvertes }, (_, k) => parSemaine.get(k) ?? 0))
  // La marge au départ : le solde connu le plus récent de chaque marge (négatif = dû).
  const marges = t.select().from(s.compte).where(eq(s.compte.type, 'marge')).all()
  let margeDepart = 0
  let margeDepartDate: string | null = null
  for (const c of marges) {
    const so = t.select().from(s.solde).where(eq(s.solde.compteId, c.id)).orderBy(desc(s.solde.date)).limit(1).get()
    if (!so) continue
    margeDepart += so.soldeCents
    if (!margeDepartDate || so.date > margeDepartDate) margeDepartDate = so.date
  }
  // Semaine par semaine : le flux net s'ajoute à la marge (votre ligne absorbe le reste).
  prevus.sort((a, b) => a.date.localeCompare(b.date))
  const semaines: Semaine[] = []
  let marge = margeDepart
  for (let i = 0; i < Math.ceil(jours / 7); i++) {
    const de = plusJours(depart, i * 7)
    const a = plusJours(de, 7)
    const lot = prevus.filter((p) => p.date > de && p.date <= a)
    const entrees = lot.filter((p) => p.cents > 0).reduce((x, p) => x + p.cents, 0)
    const sorties = lot.filter((p) => p.cents < 0).reduce((x, p) => x - p.cents, 0) + rythme
    marge += entrees - sorties
    semaines.push({ debut: de, entrees, sorties, marge })
  }
  const pointBas = semaines.reduce<Semaine | null>((x, w) => (!x || w.marge < x.marge ? w : x), null)
  return { depart, fin, prevus, semaines, margeDepart, margeDepartDate, rythme, pointBas }
}
