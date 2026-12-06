// Analyses mesurées : réconciliation, revenus et revenus attendus, budgets, comptes de résultat des biens, valeur nette
// et dettes. Tout passe par les règles comptables (ledger/definitions) et par les soldes aux dates exactes (ensemble).
import { and, asc, desc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm'
import { bd as base, type BD } from './db'
import * as s from './db/schema'
import { creer, modifier, supprimer, type Qui } from './journal'
import { dateCourte, montant } from './format'
import { COMPTES_DU_FLUX, depensesParCategorieEtMois, estDepense, estRevenu, flux, mois, pont, revenusDepenses, type OpComptable } from './ledger/definitions'
import { fraisAirbnb } from './chalet-impot'
import { finDuMois, lienOperations, mesure, moisSuivant, periode, soldeAu, totalDepenses, TYPES_AVOIR, TYPES_DETTE, variations, veille, type Mesure, type Variation } from './ensemble'

/** Un revenu dont la catégorie dit à quel bien il appartient. */
export const BIEN_DE_CATEGORIE: Record<string, string> = { 'location-chalet': 'chalet', loyer: 'duplex' }
const PLACEMENTS = TYPES_AVOIR.filter((x) => x !== 'cheques') as string[]

export type OpA = OpComptable & {
  id: string
  compteId: string
  compteNom: string
  categorieNom: string | null
  marchandId: string | null
  marchandNom: string | null
  description: string
  bien: string | null
}

/** Opérations actives entre deux dates (incluses), avec le bien qui les porte : l'opération, son compte, sa catégorie. */
export function operationsEntre(t: BD, de: string, a: string): OpA[] {
  return t
    .select({
      id: s.operation.id,
      dateOperation: s.operation.dateOperation,
      montantCents: s.operation.montantCents,
      nature: s.operation.nature,
      statut: s.operation.statut,
      typeCompte: s.compte.type,
      categorieId: s.operation.categorieId,
      compteId: s.operation.compteId,
      compteNom: s.compte.nom,
      categorieNom: s.categorie.nom,
      marchandId: s.operation.marchandId,
      marchandNom: s.marchand.nom,
      description: s.operation.descriptionMasquee,
      bienOp: s.operation.bienId,
      bienCompte: s.compte.bienId,
    })
    .from(s.operation)
    .innerJoin(s.compte, eq(s.compte.id, s.operation.compteId))
    .leftJoin(s.categorie, eq(s.categorie.id, s.operation.categorieId))
    .leftJoin(s.marchand, eq(s.marchand.id, s.operation.marchandId))
    .where(and(gte(s.operation.dateOperation, de), lte(s.operation.dateOperation, a), eq(s.operation.statut, 'actif')))
    .all()
    .map(({ bienOp, bienCompte, ...o }) => ({ ...o, bien: bienOp ?? bienCompte ?? BIEN_DE_CATEGORIE[o.categorieId ?? ''] ?? null })) as OpA[]
}

const mediane = (xs: number[]) => {
  if (!xs.length) return 0
  const v = [...xs].sort((a, b) => a - b)
  const m = Math.floor(v.length / 2)
  return v.length % 2 ? v[m] : Math.round((v[m - 1] + v[m]) / 2)
}
const jours = (de: string, a: string) => Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86_400_000)
const plusJours = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
/** N jours ouvrables après une date (samedi et dimanche sautés). */
export function joursOuvrables(d: string, n: number): string {
  let x = d
  let reste = n
  while (reste > 0) {
    x = plusJours(x, 1)
    const j = new Date(`${x}T12:00:00Z`).getUTCDay()
    if (j !== 0 && j !== 6) reste--
  }
  return x
}
const aujourdhuiIso = () => new Date().toISOString().slice(0, 10)

/** La période des 12 derniers mois complets, avec ses bornes en dates. */
function bornes(t: BD, aujourdhui?: string) {
  const p = periode(t, aujourdhui)
  if (!p) return null
  return { ...p, de: `${p.debut}-01`, a: finDuMois(p.fin), veille: veille(p.debut) }
}

// Réconciliation ------------------------------------------------------------------------------------------

export type Terme = { type: string; comptes: Variation[]; cents: number | null }
export type ValeurAu = { date: string; comptes: number; placements: number; dettes: number; immobilier: number; nette: number; sansSolde: string[]; immobilierEstime: boolean }

/** Valeur nette au soir d'une date : chaque compte à son solde à cette date, chaque bien à sa dernière valeur connue. */
export function valeurAu(t: BD, date: string): ValeurAu {
  const cs = t.select().from(s.compte).all()
  let comptes = 0
  let placements = 0
  let dettes = 0
  const sansSolde: string[] = []
  for (const c of cs) {
    const v = soldeAu(t, c.id, date)
    if (v == null) {
      if (c.actif && c.releveAttendu) sansSolde.push(c.nom)
      continue
    }
    if ((TYPES_DETTE as readonly string[]).includes(c.type)) dettes += v
    else if (PLACEMENTS.includes(c.type)) placements += v
    else comptes += v
  }
  let immobilier = 0
  let immobilierEstime = false
  for (const b of t.select().from(s.bien).where(eq(s.bien.actif, true)).all()) {
    const avant = t.select().from(s.evaluation).where(and(eq(s.evaluation.bienId, b.id), lte(s.evaluation.date, date))).orderBy(desc(s.evaluation.date)).limit(1).get()
    const e = avant ?? t.select().from(s.evaluation).where(eq(s.evaluation.bienId, b.id)).orderBy(asc(s.evaluation.date)).limit(1).get()
    if (!e) continue
    if (!avant) immobilierEstime = true
    immobilier += e.valeurCents
  }
  return { date, comptes, placements, dettes, immobilier, nette: comptes + placements + dettes + immobilier, sansSolde, immobilierEstime }
}

/**
 * Seuil de la vérification des chiffres : le plus grand de 500 $ et de 0,2 % des sorties des 12 mois (dépenses,
 * capital remboursé et épargne). Rapporté à ce qui sort vraiment, pas à la valeur nette, il ne laisse pas passer
 * quelques milliers de dollars d'écart.
 */
export const SEUIL_VERIFICATION = { minimumCents: 50_000, partDesSorties: 0.002 }
export const seuilVerification = (sortiesCents: number) => Math.max(SEUIL_VERIFICATION.minimumCents, Math.round(Math.abs(sortiesCents) * SEUIL_VERIFICATION.partDesSorties))

export type Verification = {
  seuil: number
  sorties: number
  /** Le flux retrouvé dans les soldes ; null tant qu'un solde manque. */
  flux: { ecart: number | null; tient: boolean | null }
  vn: { ecart: number; tient: boolean }
  /** Les deux contrôles tiennent ; null tant qu'un solde manque. */
  tient: boolean | null
}

export type Reconciliation = {
  periode: { debut: string; fin: string; de: string; a: string; veille: string }
  mesure: Mesure
  verification: Verification
  flux: number
  termes: Terme[]
  /** Flux moins la somme des variations ; null tant qu'un terme manque. */
  ecartFlux: number | null
  vn: {
    avant: ValeurAu
    apres: ValeurAu
    resultat: number
    rendement: number
    apports: number
    reevaluation: number
    attendue: number
    ecart: number
  }
}

export function reconciliation(t: BD = base(), aujourdhui?: string): Reconciliation | null {
  const p = bornes(t, aujourdhui)
  if (!p) return null
  const ops = operationsEntre(t, p.de, p.a)
  const vs = variations(t, p.debut, p.fin)
  const termes: Terme[] = (['cheques', 'marge', 'carte'] as const).map((type) => {
    const comptes = vs.filter((v) => v.type === type)
    const connu = comptes.every((v) => v.avant != null && v.apres != null)
    return { type, comptes, cents: connu ? comptes.reduce((x, v) => x + v.apres! - v.avant!, 0) : null }
  })
  const f = flux(ops)
  const ecartFlux = termes.every((x) => x.cents != null) ? f - termes.reduce((x, v) => x + (v.cents ?? 0), 0) : null
  const avant = valeurAu(t, p.veille)
  const apres = valeurAu(t, p.a)
  const { resultat } = revenusDepenses(ops)
  // L'épargne versée depuis les comptes du flux n'est pas un rendement ; les revenus déjà comptés dans le résultat non plus.
  const apports = -(pont(ops).find((l) => l.cle === 'epargne')?.cents ?? 0)
  const revenusPlacements = ops.filter((o) => PLACEMENTS.includes(o.typeCompte) && (estRevenu(o.nature) || estDepense(o.nature))).reduce((x, o) => x + o.montantCents, 0)
  const rendement = apres.placements - avant.placements - apports - revenusPlacements
  const reevaluation = apres.immobilier - avant.immobilier
  const attendue = avant.nette + resultat + rendement + reevaluation
  const lignesPont = pont(ops)
  const sortiDuFlux = (cle: string) => Math.max(0, -(lignesPont.find((l) => l.cle === cle)?.cents ?? 0))
  const sorties = totalDepenses(t, p) + sortiDuFlux('capital') + sortiDuFlux('epargne')
  const seuil = seuilVerification(sorties)
  const ecartVn = apres.nette - attendue
  const fluxTient = ecartFlux == null ? null : Math.abs(ecartFlux) <= seuil
  const vnTient = Math.abs(ecartVn) <= seuil
  return {
    periode: { debut: p.debut, fin: p.fin, de: p.de, a: p.a, veille: p.veille },
    mesure: mesure(p, ops.map((o) => mois(o.dateOperation))),
    verification: { seuil, sorties, flux: { ecart: ecartFlux, tient: fluxTient }, vn: { ecart: ecartVn, tient: vnTient }, tient: fluxTient == null ? null : fluxTient && vnTient },
    flux: f,
    termes,
    ecartFlux,
    vn: { avant, apres, resultat, rendement, apports, reevaluation, attendue, ecart: ecartVn },
  }
}

// Revenus ---------------------------------------------------------------------------------------------------

export type Source = { cle: string; nom: string; categorie: string | null; cents: number; n: number; /** Transactions filtré sur ce qui compose la ligne. */ lien?: string }
export type Attendu = {
  cle: string
  nom: string
  compte: string
  frequence: 'aux deux semaines' | 'deux fois par mois' | 'mensuel' | 'annuel'
  dernier: string
  prochain: string
  montant: number
  /** à venir · à confirmer : la date est passée mais le relevé qui la couvre n'est pas encore là · en retard · interrompu */
  statut: 'a_venir' | 'a_confirmer' | 'en_retard' | 'interrompu'
  couvertJusquau: string
}
export type Revenus = {
  periode: { debut: string; fin: string }
  mesure: Mesure
  total: number
  /** Total divisé par les mois mesurés, jamais par 12 s'il en manque. */
  parMoisMoyen: number
  locatif: number
  parMois: { mois: string; cents: number }[]
  sources: Source[]
  attendus: Attendu[]
  aClasser: { n: number; cents: number }
}

/** La clé d'une source : le marchand reconnu, sinon le texte sans les chiffres (numéros de dépôt, dates). */
const cleSource = (o: { marchandId: string | null; description: string }) => o.marchandId ?? o.description.toUpperCase().replace(/[0-9#*/.-]+/g, ' ').replace(/\s+/g, ' ').trim()

/** Jusqu'où les relevés d'un compte sont connus : la dernière opération ou le dernier solde. */
function couverture(t: BD, compteId: string): string {
  const o = t.select({ d: sql<string | null>`max(${s.operation.dateOperation})` }).from(s.operation).where(eq(s.operation.compteId, compteId)).get()?.d
  const so = t.select({ d: sql<string | null>`max(${s.solde.date})` }).from(s.solde).where(eq(s.solde.compteId, compteId)).get()?.d
  return [o, so].filter(Boolean).sort().pop() ?? '0000-00-00'
}

/**
 * Les revenus qui reviennent (paies, loyer, plateformes) deviennent des séries attendues : la prochaine date est la
 * dernière plus l'intervalle habituel. Un revenu est « en retard » seulement si le relevé de son compte couvre déjà sa
 * date plus 3 jours ouvrables ; avant cela, il est « à confirmer » : le relevé n'est simplement pas encore déposé.
 */
export function revenusAttendus(t: BD, aujourdhui = aujourdhuiIso()): Attendu[] {
  const de = plusJours(aujourdhui, -420)
  const ops = operationsEntre(t, de, aujourdhui).filter((o) => estRevenu(o.nature) && o.montantCents > 0)
  const par = new Map<string, OpA[]>()
  for (const o of ops) {
    const k = `${o.compteId}|${cleSource(o)}`
    par.set(k, [...(par.get(k) ?? []), o])
  }
  const res: Attendu[] = []
  for (const [k, liste] of par) {
    const v = liste.sort((a, b) => a.dateOperation.localeCompare(b.dateOperation))
    const dates = [...new Set(v.map((o) => o.dateOperation))]
    if (dates.length < 3) continue
    const ecarts = dates.slice(1).map((d, i) => jours(dates[i], d))
    const m = mediane(ecarts.slice(-6))
    // Une paie à dates fixes, le 1er et le 15 (avancée au jour ouvrable d'avant) : ce n'est pas une paie aux deux semaines.
    const fixe = m >= 12 && m <= 17 ? quinzaine(dates) : null
    const frequence = fixe ? 'deux fois par mois' : m >= 12 && m <= 17 ? 'aux deux semaines' : m >= 26 && m <= 35 ? 'mensuel' : m >= 350 && m <= 380 ? 'annuel' : null
    if (!frequence) continue
    // Une série régulière : la plupart des écarts récents restent proches de l'habituel.
    const reguliers = ecarts.slice(-6).filter((e) => Math.abs(e - m) <= Math.max(4, m * 0.2)).length
    if (!fixe && reguliers < Math.ceil(ecarts.slice(-6).length * 0.6)) continue
    const dernier = dates[dates.length - 1]
    const prochain = fixe ?? plusJours(dernier, m)
    const couvert = couverture(t, v[0].compteId)
    const limite = joursOuvrables(prochain, 3)
    let statut: Attendu['statut'] = prochain > aujourdhui ? 'a_venir' : 'a_confirmer'
    if (limite <= couvert) statut = jours(dernier, couvert) > 2 * m + 5 ? 'interrompu' : 'en_retard'
    const recents = v.slice(-3).map((o) => o.montantCents)
    res.push({ cle: k, nom: v[v.length - 1].marchandNom ?? v[v.length - 1].description, compte: v[0].compteNom, frequence, dernier, prochain, montant: mediane(recents), statut, couvertJusquau: couvert })
  }
  const ordre = { en_retard: 0, a_confirmer: 1, a_venir: 2, interrompu: 3 }
  return res.sort((a, b) => ordre[a.statut] - ordre[b.statut] || a.prochain.localeCompare(b.prochain))
}

/**
 * Le 1er ou le 15 auquel une date se rattache : jusqu'à 3 jours avant (une paie du 15 tombée un dimanche arrive le
 * vendredi 13) ou 2 jours après (un congé le lundi).
 */
function jourFixe(d: string): string | null {
  const m = d.slice(0, 7)
  const candidats = [`${m}-01`, `${m}-15`, `${moisSuivant(m)}-01`]
  return candidats.find((c) => jours(c, d) >= -3 && jours(c, d) <= 2) ?? null
}

/**
 * Une série versée le 1er et le 15 de chaque mois : la date du prochain versement (le 15 après un 1er, le 1er du mois
 * suivant après un 15) ; null si les derniers dépôts ne tombent pas tous sur ces deux jours, en alternance.
 */
export function quinzaine(dates: string[]): string | null {
  const recents = dates.slice(-8)
  if (recents.length < 4) return null
  const fixes = recents.map(jourFixe)
  if (fixes.some((f) => f == null)) return null
  const jour = (f: string) => f.slice(8, 10)
  if (!fixes.slice(1).every((f, i) => jour(f!) !== jour(fixes[i]!))) return null
  const dernier = fixes[fixes.length - 1]!
  return jour(dernier) === '01' ? `${dernier.slice(0, 7)}-15` : `${moisSuivant(dernier.slice(0, 7))}-01`
}

/** Dépôts sur les comptes du flux que rien n'explique encore : ni catégorie, ni virement apparié. */
export function depotsAClasser(t: BD): { n: number; cents: number } {
  const r = t
    .select({ n: sql<number>`count(*)`, c: sql<number>`coalesce(sum(${s.operation.montantCents}), 0)` })
    .from(s.operation)
    .innerJoin(s.compte, eq(s.compte.id, s.operation.compteId))
    .where(and(eq(s.operation.statut, 'actif'), isNull(s.operation.categorieId), isNull(s.operation.groupeTransfert), sql`${s.operation.montantCents} > 0`, inArray(s.compte.type, [...COMPTES_DU_FLUX])))
    .get()
  return { n: r?.n ?? 0, cents: r?.c ?? 0 }
}

export function revenus(t: BD = base(), aujourdhui?: string): Revenus | null {
  const p = bornes(t, aujourdhui)
  if (!p) return null
  const tous = operationsEntre(t, p.de, p.a)
  const me = mesure(p, tous.map((o) => mois(o.dateOperation)))
  const ops = tous.filter((o) => estRevenu(o.nature))
  const par = new Map<string, Source>()
  for (const o of ops) {
    const k = `${o.categorieId ?? ''}|${cleSource(o)}`
    const x = par.get(k) ?? { cle: k, nom: o.marchandNom ?? o.description, categorie: o.categorieNom, cents: 0, n: 0, lien: lienOperations({ du: p.debut, au: p.fin, categorie: o.categorieId ?? 'aucune', nature: 'revenu', marchand: o.marchandId }) }
    x.cents += o.montantCents
    x.n++
    par.set(k, x)
  }
  const total = ops.reduce((x, o) => x + o.montantCents, 0)
  return {
    periode: { debut: p.debut, fin: p.fin },
    mesure: me,
    total,
    parMoisMoyen: Math.round(total / Math.max(1, me.moisMesures)),
    locatif: ops.filter((o) => o.categorieId && BIEN_DE_CATEGORIE[o.categorieId]).reduce((x, o) => x + o.montantCents, 0),
    parMois: p.mois.map((m) => ({ mois: m, cents: ops.filter((o) => mois(o.dateOperation) === m).reduce((x, o) => x + o.montantCents, 0) })),
    sources: [...par.values()].sort((a, b) => b.cents - a.cents),
    attendus: revenusAttendus(t, aujourdhui),
    aClasser: depotsAClasser(t),
  }
}

// Budgets ---------------------------------------------------------------------------------------------------

export type LigneBudget = {
  categorieId: string
  nom: string
  periode: 'mois' | 'an'
  montant: number
  /** Mois : le dernier mois clos. An : la dépense depuis le début de la période de l'enveloppe (= depenseDepuis). */
  depense: number
  libelle: string
  /** Mois seulement : le mois en cours, et la part du mois écoulée selon les relevés. */
  enCours?: { mois: string; depense: number; au: string; partDuMois: number }
  // An seulement : l'enveloppe se compte par année civile, depuis sa date de départ l'année où elle est fixée.
  /** Début de la période : le 1er janvier, ou la date de départ du budget l'année où il est fixé. */
  debutPeriode?: string
  /** Fin de la période : le 31 décembre. */
  finPeriode?: string
  /** Dépensé depuis le début de la période, jusqu'au dernier jour connu des relevés. */
  depenseDepuis?: number
  /** Dernier jour compté (dernière opération connue, au plus aujourd'hui). */
  au?: string
  /** L'enveloppe de la période : le budget annuel au prorata des jours, l'année de départ. */
  enveloppePeriode?: number
  /** Le rythme annualisé, comparable au budget annuel ; absent avant 30 jours écoulés. */
  projeteAn?: number
  /** Les 12 derniers mois complets, en repère seulement : jamais une alerte. */
  repere12Mois?: number
  /** Dépensé depuis le début de la période au-delà de l'enveloppe de la période. */
  depasse?: boolean
}
export type Fixe = { compteId: string; nom: string; parMois: number; frequence: string | null }
export type PropositionBudget = { categorieId: string; nom: string; periode: 'mois' | 'an'; montant: number; base: string }
export type SansBudget = { categorieId: string; nom: string; dernier: number; mediane: number; auDessus: boolean }
export type Budgets = {
  periode: { debut: string; fin: string }
  mesure: Mesure
  lignes: LigneBudget[]
  fixes: Fixe[]
  sansBudget: SansBudget[]
  /** Nombre de mois d'avant qui servent à la médiane. */
  moisHistorique: number
  /** « Proposer des budgets » : un montant par catégorie sans budget, tiré de votre médiane (au mois) ou de vos 12 mois (sur 12 mois). */
  propositions: PropositionBudget[]
  categories: { id: string; nom: string; groupe: string }[]
}

/** Un paiement ramené au mois : aux deux semaines × 26 / 12, à la semaine × 52 / 12. */
export function parMois(cents: number, frequence: string | null): number {
  if (frequence === 'aux_deux_semaines') return Math.round((cents * 26) / 12)
  if (frequence === 'hebdomadaire') return Math.round((cents * 52) / 12)
  return cents
}

const joursAn = (an: string) => jours(`${an}-01-01`, `${Number(an) + 1}-01-01`)

/**
 * La fenêtre d'une enveloppe annuelle : l'année civile d'aujourd'hui, de janvier à décembre, et à partir de la date de
 * départ du budget l'année où il est fixé. Jamais une dépense d'avant la date de départ. C'est la seule fonction à
 * changer pour passer à « 12 mois depuis la date de départ ».
 */
export function fenetreAnnuelle(depuis: string, aujourdhui: string): { debut: string; fin: string; part: number } {
  const an = aujourdhui.slice(0, 4)
  const debut = depuis > `${an}-01-01` ? depuis : `${an}-01-01`
  const fin = `${an}-12-31`
  const part = debut > fin ? 0 : (jours(debut, fin) + 1) / joursAn(an)
  return { debut, fin, part }
}

/** Une enveloppe annuelle mesurée sur sa fenêtre : dépensé depuis le début, enveloppe au prorata, rythme annualisé. */
function enveloppe(t: BD, b: { categorieId: string; montantCents: number; depuis: string }, aujourdhui: string, dernierJour: string) {
  const f = fenetreAnnuelle(b.depuis, aujourdhui)
  const au = dernierJour < aujourdhui ? dernierJour : aujourdhui
  const ops = au >= f.debut ? operationsEntre(t, f.debut, au) : []
  const depenseDepuis = depensesParCategorieEtMois(ops).get(b.categorieId)
  const depense = depenseDepuis ? [...depenseDepuis.values()].reduce((x, v) => x + v, 0) : 0
  const ecoules = au >= f.debut ? jours(f.debut, au) + 1 : 0
  const enveloppePeriode = Math.round(b.montantCents * f.part)
  return {
    debutPeriode: f.debut,
    finPeriode: f.fin,
    au,
    depenseDepuis: depense,
    enveloppePeriode,
    projeteAn: ecoules >= 30 ? Math.round((depense / ecoules) * joursAn(aujourdhui.slice(0, 4))) : undefined,
    depasse: depense > enveloppePeriode,
  }
}

export function budgets(t: BD = base(), aujourdhui?: string): Budgets | null {
  const p = bornes(t, aujourdhui)
  if (!p) return null
  const enCours = moisSuivant(p.fin)
  const ops = operationsEntre(t, `${moisSuivant(p.debut, -12)}-01`, finDuMois(enCours))
  const parCat = depensesParCategorieEtMois(ops)
  const somme = (cat: string, liste: string[]) => liste.reduce((x, m) => x + (parCat.get(cat)?.get(m) ?? 0), 0)
  const cats = t.select().from(s.categorie).where(and(eq(s.categorie.actif, true), inArray(s.categorie.nature, ['depense', 'interets']))).orderBy(asc(s.categorie.ordre)).all()
  const nomDe = new Map(cats.map((c) => [c.id, c.nom]))
  const auCourant = ops.filter((o) => mois(o.dateOperation) === enCours).map((o) => o.dateOperation).sort().pop()
  const jour = aujourdhui ?? aujourdhuiIso()
  const dernierJour = t.select({ d: sql<string | null>`max(${s.operation.dateOperation})` }).from(s.operation).where(and(eq(s.operation.statut, 'actif'), lte(s.operation.dateOperation, jour))).get()?.d ?? jour
  const lignes: LigneBudget[] = t
    .select()
    .from(s.budget)
    .all()
    .map((b) => {
      const nom = nomDe.get(b.categorieId) ?? b.categorieId
      if (b.periode === 'an') {
        const e = enveloppe(t, b, jour, dernierJour)
        return { categorieId: b.categorieId, nom, periode: 'an' as const, montant: b.montantCents, depense: e.depenseDepuis, libelle: `depuis le ${dateCourte(e.debutPeriode)}`, ...e, repere12Mois: somme(b.categorieId, p.mois) }
      }
      const l: LigneBudget = { categorieId: b.categorieId, nom, periode: 'mois', montant: b.montantCents, depense: somme(b.categorieId, [p.fin]), libelle: 'dernier mois clos' }
      if (auCourant) {
        const total = Number(finDuMois(enCours).slice(8, 10))
        l.enCours = { mois: enCours, depense: somme(b.categorieId, [enCours]), au: auCourant, partDuMois: Number(auCourant.slice(8, 10)) / total }
      }
      return l
    })
    .sort((a, b) => (a.periode === b.periode ? b.montant - a.montant : a.periode === 'mois' ? -1 : 1))
  const fixes = t
    .select({ c: s.compte, d: s.dette })
    .from(s.dette)
    .innerJoin(s.compte, eq(s.compte.id, s.dette.compteId))
    .where(and(eq(s.compte.actif, true), sql`${s.dette.paiementCents} > 0`))
    .all()
    .map(({ c, d }) => ({ compteId: c.id, nom: c.nom, parMois: parMois(d.paiementCents!, d.frequence), frequence: d.frequence }))
    .sort((a, b) => b.parMois - a.parMois)
  const avecBudget = new Set(lignes.map((l) => l.categorieId))
  // La médiane ne prend que les mois couverts par vos relevés : avant le premier, il n'y a rien à comparer.
  const premier = t.select({ d: sql<string | null>`min(${s.operation.dateOperation})` }).from(s.operation).get()?.d?.slice(0, 7) ?? p.fin
  const precedents = Array.from({ length: 11 }, (_, i) => moisSuivant(p.fin, -(i + 1))).filter((m) => m >= premier)
  const sansBudget = cats
    .filter((c) => !avecBudget.has(c.id) && c.nature === 'depense')
    .map((c) => {
      const dernier = somme(c.id, [p.fin])
      const med = mediane(precedents.map((m) => parCat.get(c.id)?.get(m) ?? 0))
      return { categorieId: c.id, nom: c.nom, dernier, mediane: med, auDessus: precedents.length >= 2 && dernier > med * 1.25 && dernier - med >= 5_000 }
    })
    .filter((x) => x.dernier > 0 || x.mediane > 0)
    .sort((a, b) => b.dernier - a.dernier)
  // Proposer des budgets : une dépense de presque chaque mois prend sa médiane, au mois ; une dépense d'occasion
  // (moins de 6 mois sur 12) prend ses 12 mois, sur 12 mois. Arrondis à 10 $ (au mois) et 100 $ (sur 12 mois).
  const fenetre = [p.fin, ...precedents]
  const propositions: PropositionBudget[] =
    fenetre.length < 3
      ? []
      : sansBudget
          .flatMap((x): PropositionBudget[] => {
            const parMoisVus = fenetre.map((m) => parCat.get(x.categorieId)?.get(m) ?? 0)
            const actifs = parMoisVus.filter((v) => v > 0).length
            const an = parMoisVus.reduce((a, v) => a + v, 0)
            if (actifs >= Math.min(6, fenetre.length)) {
              const med = mediane(parMoisVus)
              const m = Math.round(med / 1_000) * 1_000
              return m >= 5_000 ? [{ categorieId: x.categorieId, nom: x.nom, periode: 'mois' as const, montant: m, base: `médiane de ${fenetre.length} mois` }] : []
            }
            const a = Math.round((an * 12) / fenetre.length / 10_000) * 10_000
            return a >= 30_000 ? [{ categorieId: x.categorieId, nom: x.nom, periode: 'an' as const, montant: a, base: fenetre.length >= 12 ? '12 derniers mois' : `${fenetre.length} mois ramenés à 12` }] : []
          })
          .sort((a, b) => (b.periode === 'an' ? b.montant / 12 : b.montant) - (a.periode === 'an' ? a.montant / 12 : a.montant))
  return { periode: { debut: p.debut, fin: p.fin }, mesure: mesure(p, ops.filter((o) => p.mois.includes(mois(o.dateOperation))).map((o) => mois(o.dateOperation))), lignes, fixes, sansBudget, moisHistorique: precedents.length, propositions, categories: cats.filter((c) => c.nature === 'depense').map((c) => ({ id: c.id, nom: c.nom, groupe: c.groupe })) }
}

export function enregistrerBudget(t: BD, v: { categorieId: string; periode: 'mois' | 'an'; montantCents: number }, qui: Qui, aujourdhui = aujourdhuiIso()) {
  const cat = t.select().from(s.categorie).where(eq(s.categorie.id, v.categorieId)).get()
  if (!cat || !estDepense(cat.nature)) throw new Error('Choisissez une catégorie de dépense.')
  if (!(v.montantCents > 0)) throw new Error('Le budget doit être plus grand que 0 $.')
  const resume = `Budget ${cat.nom} : ${(v.montantCents / 100).toFixed(0)} $ ${v.periode === 'mois' ? 'par mois' : 'par an, de janvier à décembre'}`
  const deja = t.select().from(s.budget).where(eq(s.budget.categorieId, v.categorieId)).get()
  if (deja) modifier(t, 'budget', v.categorieId, { periode: v.periode, montantCents: v.montantCents }, qui, resume)
  else creer(t, 'budget', { ...v, depuis: aujourdhui }, qui, resume)
}

export function retirerBudget(t: BD, categorieId: string, qui: Qui) {
  supprimer(t, 'budget', categorieId, qui, `Budget retiré : ${categorieId}`)
}

// Biens : comptes de résultat ---------------------------------------------------------------------------------

export type CompteDeResultat = {
  bien: { id: string; nom: string; proRata: number; valeur: { cents: number; date: string; source: string } | null }
  periode: { debut: string; fin: string }
  mesure: Mesure
  revenus: Source[]
  depenses: (Source & { origine: LigneFrais['origine'] | 'rapport' })[]
  totalRevenus: number
  totalDepenses: number
  resultat: number
  capital: number
  auComptant: number
  parMois: { mois: string; cents: number }[]
  interetsEstimes: boolean
  /** Duplex : les dépenses communes sont ramenées à la part du logement loué. */
  proRataApplique: boolean
  /** Les frais du bien entrés dans l'app, chacun avec ce qui en a été compté. */
  frais: LigneFrais[]
  /** La part des dépenses qui vient de montants déclarés (pas vus dans les relevés). */
  totalDeclare: number
  /** Chalet : les frais Airbnb reconstitués d'après son rapport, et la période qu'il couvre. */
  airbnb: ReturnType<typeof fraisAirbnb>
  /** Ce qui porte le bien mais n'entre pas à son compte de résultat (l'électricité des étages de la famille), au montant payé. */
  hors: (Source & { raison: string })[]
}

/**
 * Un immeuble en partie habité (le duplex) : son électricité est celle des étages de la famille, le locataire paie la
 * sienne (Houssein, 6 déc. 2026, D10). Elle reste une dépense de la famille, mais rien n'en est déduit comme dépense de
 * location : ni les paiements, ni un frais « Hydro » ou « Électricité » entré pour le bien.
 */
export const RAISON_ELECTRICITE = 'Électricité de vos étages : le locataire paie la sienne, rien n’est déduit comme dépense de location.'
export const estElectricite = (...textes: (string | null | undefined)[]) => textes.some((x) => !!x && /\bhydro\b|electricit/.test(normaliser(x)))

/** Un frais du bien : ses paiements trouvés dans les relevés, sinon son montant déclaré, sinon rien. */
export type LigneFrais = {
  id: string
  nom: string
  montantCents: number | null
  periode: 'mois' | 'an'
  motif: string | null
  origine: 'releves' | 'declare' | 'absent'
  /** Sur 12 mois, part louée appliquée. */
  cents: number
  n: number
  /** Combien de paiements viennent de vos choix, de son texte, ou parce qu'ils ressemblent à vos choix. */
  lies: number
  parMotif: number
  semblables: number
}
export type FraisSaisi = { nom: string; montantCents: number | null; periode: 'mois' | 'an'; motif: string | null }

/** Minuscules, sans accents ni espaces doublés : « Ménage  CHALET » → « menage chalet ». */
export const normaliser = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
/** Ce qui peut payer un frais : une sortie d'un compte du flux qui n'est ni capital, ni épargne, ni intérêts, ni revenu. */
const PEUT_PAYER_UN_FRAIS = (o: OpA) =>
  o.montantCents < 0 && (COMPTES_DU_FLUX as readonly string[]).includes(o.typeCompte) && !['capital', 'epargne', 'interets', 'revenu'].includes(o.nature ?? '')
/** L'empreinte d'un paiement : la même après une relecture des relevés. */
export const empreinte = (o: { compteId: string; dateOperation?: string; date?: string; montantCents: number; description: string }) =>
  `${o.compteId}|${o.dateOperation ?? o.date}|${o.montantCents}|${normaliser(o.description)}`

/**
 * Les frais d'un bien comptés sur la période. Pour chacun, dans l'ordre : les paiements que vous avez liés, ceux que son
 * texte reconnaît, et ceux qui ressemblent à vos paiements liés (même compte, même texte, montant à ±40 % de leur médiane),
 * sauf ceux que vous avez exclus. Rien de trouvé : son montant déclaré. Un paiement n'est jamais compté deux fois.
 */
function compterFrais(t: BD, bienId: string, ops: OpA[], part: number): { lignes: LigneFrais[]; vus: Set<string> } {
  const vus = new Set<string>()
  const frais = fraisDuBien(t, bienId)
  const choix = frais.length ? t.select().from(s.fraisPaiement).where(inArray(s.fraisPaiement.fraisId, frais.map((f) => f.id))).all() : []
  // Un paiement lié à un frais n'est proposé à aucun autre.
  const liesPartout = new Set(choix.filter((c) => c.choix === 'lie').map((c) => empreinte(c)))
  const candidats = ops.filter(PEUT_PAYER_UN_FRAIS)
  const lignes = frais.map((f): LigneFrais => {
    const miens = choix.filter((c) => c.fraisId === f.id)
    const lies = new Set(miens.filter((c) => c.choix === 'lie').map((c) => empreinte(c)))
    const exclus = new Set(miens.filter((c) => c.choix === 'exclu').map((c) => empreinte(c)))
    const libre = (o: OpA) => !vus.has(o.id) && !exclus.has(empreinte(o))
    const parLien = candidats.filter((o) => libre(o) && lies.has(empreinte(o)))
    parLien.forEach((o) => vus.add(o.id))
    const m = f.motif ? normaliser(f.motif) : ''
    const parMotif = m ? candidats.filter((o) => libre(o) && !liesPartout.has(empreinte(o)) && (normaliser(o.description).includes(m) || normaliser(o.marchandNom ?? '').includes(m))) : []
    parMotif.forEach((o) => vus.add(o.id))
    const modeles = miens.filter((c) => c.choix === 'lie')
    const med = mediane(modeles.map((c) => -c.montantCents))
    const textes = new Set(modeles.map((c) => `${c.compteId}|${normaliser(c.description)}`))
    const semblables = modeles.length
      ? candidats.filter((o) => libre(o) && !liesPartout.has(empreinte(o)) && textes.has(`${o.compteId}|${normaliser(o.description)}`) && -o.montantCents >= med * 0.6 && -o.montantCents <= med * 1.4)
      : []
    semblables.forEach((o) => vus.add(o.id))
    const payes = [...parLien, ...parMotif, ...semblables]
    const declare = f.montantCents != null ? f.montantCents * (f.periode === 'mois' ? 12 : 1) : null
    const origine = payes.length ? 'releves' : declare != null ? 'declare' : 'absent'
    const brut = payes.length ? -payes.reduce((x, o) => x + o.montantCents, 0) : declare ?? 0
    return { id: f.id, nom: f.nom, montantCents: f.montantCents, periode: f.periode, motif: f.motif, origine, cents: Math.round(brut * part), n: payes.length, lies: parLien.length, parMotif: parMotif.length, semblables: semblables.length }
  })
  return { lignes, vus }
}

/** Les catégories où se cachent les factures d'un bien (ou pas de catégorie du tout). */
const SERVICES = ['', 'maison', 'assurances', 'frais', 'comptant', 'auto']

export type PaiementPropose = { id: string; date: string; compte: string; description: string; cents: number; etat: 'lie' | 'motif' | 'semblable' | 'propose'; ailleurs: string | null; fois?: number }

/**
 * Les paiements à montrer pour un frais : ceux déjà comptés (liés, par le texte, semblables), puis des propositions :
 * les sorties des 12 mois dont le montant va avec le montant déclaré (d'un dixième à trois fois un versement),
 * les factures payées d'abord. Un paiement déjà lié à un autre frais le dit.
 */
export function paiementsProposes(t: BD, fraisId: string, aujourdhui?: string, chercher?: string): PaiementPropose[] {
  const f = t.select().from(s.fraisBien).where(eq(s.fraisBien.id, fraisId)).get()
  const p = bornes(t, aujourdhui)
  if (!f || !p) return []
  const b = t.select().from(s.bien).where(eq(s.bien.id, f.bienId)).get()
  const part = b && b.proRataLocatif > 0 ? b.proRataLocatif / 10_000 : 1
  const ops = operationsEntre(t, p.de, p.a)
  const { lignes, vus } = compterFrais(t, f.bienId, ops, part)
  const autres = new Map<string, string>()
  const tous = t.select({ c: s.fraisPaiement, nom: s.fraisBien.nom }).from(s.fraisPaiement).innerJoin(s.fraisBien, eq(s.fraisBien.id, s.fraisPaiement.fraisId)).all()
  for (const x of tous) if (x.c.fraisId !== fraisId && x.c.choix === 'lie') autres.set(empreinte(x.c), x.nom)
  const miens = tous.filter((x) => x.c.fraisId === fraisId)
  const lies = new Set(miens.filter((x) => x.c.choix === 'lie').map((x) => empreinte(x.c)))
  const m = f.motif ? normaliser(f.motif) : ''
  const modeles = new Set(miens.filter((x) => x.c.choix === 'lie').map((x) => `${x.c.compteId}|${normaliser(x.c.description)}`))
  void lignes
  const etat = (o: OpA): PaiementPropose['etat'] | null => {
    if (lies.has(empreinte(o)) && vus.has(o.id)) return 'lie'
    if (!vus.has(o.id)) return null
    if (m && (normaliser(o.description).includes(m) || normaliser(o.marchandNom ?? '').includes(m))) return 'motif'
    if (modeles.has(`${o.compteId}|${normaliser(o.description)}`)) return 'semblable'
    return null
  }
  const verse = f.montantCents ?? 0
  // Le versement habituel : la médiane des paiements déjà liés, sinon le montant déclaré. Une facture payée en retard
  // l'est souvent en double ou en triple (deux mensualités d'Hydro d'un coup) : elle est proposée en premier, avec « 2 versements ».
  const liesCents = miens.filter((x) => x.c.choix === 'lie').map((x) => -x.c.montantCents).filter((c) => c > 0)
  const habituel = liesCents.length >= 2 ? mediane(liesCents) : f.periode === 'mois' ? verse : 0
  const fois = (c: number) => {
    if (habituel <= 0) return null
    const k = Math.round(c / habituel)
    return k >= 1 && k <= 3 && Math.abs(c / (k * habituel) - 1) <= 0.03 ? k : null
  }
  const facture = (o: OpA) => /paiem|fact|pmt|facture|virement envoy|cheque|chq/i.test(normaliser(o.description))
  const q = chercher ? normaliser(chercher) : ''
  const comptes: PaiementPropose[] = []
  const proposes: (PaiementPropose & { rang: number })[] = []
  for (const o of ops) {
    if (!PEUT_PAYER_UN_FRAIS(o)) continue
    const e = etat(o)
    const x = { id: o.id, date: o.dateOperation, compte: o.compteNom, description: o.description, cents: -o.montantCents, ailleurs: autres.get(empreinte(o)) ?? null }
    if (e) {
      comptes.push({ ...x, etat: e })
      continue
    }
    if (vus.has(o.id)) continue
    if (q) {
      const texte = normaliser(`${o.description} ${o.marchandNom ?? ''} ${(x.cents / 100).toFixed(2)} ${(x.cents / 100).toFixed(2).replace('.', ',')}`)
      if (texte.includes(q) || texte.includes(q.replace(/\s/g, ''))) proposes.push({ ...x, etat: 'propose', rang: 0 })
      continue
    }
    // Proposé : une facture payée (sans nom de fournisseur, souvent) dont le montant va avec le frais ; sinon une dépense
    // de maison, d'assurance, de frais ou sans catégorie, d'un montant proche. Jamais l'épicerie, les restos, le magasinage.
    if (['paiement-carte', 'avance-marge', 'virement'].includes(o.categorieId ?? '')) continue
    const ecart = verse > 0 ? Math.abs(Math.log(x.cents / verse)) : 0
    const va = facture(o)
      ? verse <= 0 || (x.cents >= verse * 0.1 && x.cents <= verse * 3)
      : verse > 0 && ecart <= Math.log(1.6) && SERVICES.includes(o.categorieId ?? '')
    if (!va) continue
    const k = facture(o) ? fois(x.cents) : null
    proposes.push({ ...x, etat: 'propose', rang: k ? -1 : (facture(o) ? 0 : 1) + ecart, ...(k && k > 1 ? { fois: k } : {}) })
  }
  comptes.sort((a, c) => c.date.localeCompare(a.date))
  proposes.sort((a, c) => a.rang - c.rang || c.date.localeCompare(a.date))
  return [...comptes, ...proposes.slice(0, 40).map(({ rang: _r, ...x }) => x).sort((a, c) => c.date.localeCompare(a.date))]
}

/** Enregistre vos choix pour un frais : les cochés sont liés ; un paiement compté puis décoché est exclu de ce frais. */
export function choisirPaiements(t: BD, fraisId: string, montres: string[], coches: string[], qui: Qui) {
  const f = t.select().from(s.fraisBien).where(eq(s.fraisBien.id, fraisId)).get()
  if (!f) throw new Error('Ce frais n’existe plus.')
  const ops = montres.length ? t.select({ id: s.operation.id, compteId: s.operation.compteId, dateOperation: s.operation.dateOperation, montantCents: s.operation.montantCents, description: s.operation.descriptionMasquee }).from(s.operation).where(inArray(s.operation.id, montres)).all() : []
  const miens = t.select().from(s.fraisPaiement).where(eq(s.fraisPaiement.fraisId, fraisId)).all()
  const parEmpreinte = new Map(miens.map((c) => [empreinte(c), c]))
  const oui = new Set(coches)
  // Ce qui serait compté sans aucun choix de votre part (texte du frais, semblables à vos liens).
  const automatiques = new Set(paiementsProposes(t, fraisId).filter((x) => x.etat === 'motif' || x.etat === 'semblable').map((x) => x.id))
  let n = 0
  for (const o of ops) {
    const e = empreinte(o)
    const deja = parEmpreinte.get(e)
    const voulu = oui.has(o.id) ? 'lie' : 'exclu'
    if (deja?.choix === voulu) continue
    if (deja) supprimer(t, 'fraisPaiement', deja.id, qui, `Paiement délié de « ${f.nom} »`)
    // Décocher un paiement compté (lié, par son texte ou ses semblables) l'exclut de ce frais ; une simple proposition décochée ne laisse rien.
    if (voulu === 'exclu' && !deja && !automatiques.has(o.id)) continue
    creer(t, 'fraisPaiement', { id: `fp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, fraisId, compteId: o.compteId, date: o.dateOperation, montantCents: o.montantCents, description: o.description, choix: voulu }, qui, `${voulu === 'lie' ? 'Paiement lié à' : 'Paiement exclu de'} « ${f.nom} » : ${o.dateOperation}, ${montant(-o.montantCents)}`)
    n++
  }
  return n
}

/** Les frais entrés pour un bien (sans les compter). */
export function fraisDuBien(t: BD, bienId: string) {
  return t.select().from(s.fraisBien).where(eq(s.fraisBien.bienId, bienId)).orderBy(asc(s.fraisBien.ordre), asc(s.fraisBien.nom)).all()
}

export function enregistrerFrais(t: BD, bienId: string, f: FraisSaisi & { id?: string }, qui: Qui) {
  const nom = f.nom.trim()
  if (!nom) throw new Error('Donnez un nom au frais.')
  if (f.montantCents == null && !f.motif?.trim()) throw new Error(`« ${nom} » : entrez un montant, le texte de ses paiements sur vos relevés, ou les deux.`)
  const v = { nom, montantCents: f.montantCents, periode: f.periode, motif: f.motif?.trim() || null }
  const quoi = `${nom}${f.montantCents != null ? ` : ${(f.montantCents / 100).toFixed(0)} $ par ${f.periode}` : ''}${v.motif ? ` (relevés : « ${v.motif} »)` : ''}`
  if (f.id) {
    const deja = t.select().from(s.fraisBien).where(eq(s.fraisBien.id, f.id)).get()
    if (!deja) throw new Error('Ce frais n’existe plus.')
    modifier(t, 'fraisBien', f.id, v, qui, `Frais du ${bienId} modifié : ${quoi}`)
    return f.id
  }
  const meme = fraisDuBien(t, bienId).find((x) => normaliser(x.nom) === normaliser(nom))
  if (meme) {
    modifier(t, 'fraisBien', meme.id, v, qui, `Frais du ${bienId} modifié : ${quoi}`)
    return meme.id
  }
  const id = `frais-${bienId}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  const ordre = fraisDuBien(t, bienId).length
  creer(t, 'fraisBien', { id, bienId, ...v, ordre }, qui, `Frais du ${bienId} ajouté : ${quoi}`)
  return id
}

export function retirerFrais(t: BD, id: string, qui: Qui) {
  const f = t.select().from(s.fraisBien).where(eq(s.fraisBien.id, id)).get()
  if (!f) return
  for (const c of t.select().from(s.fraisPaiement).where(eq(s.fraisPaiement.fraisId, id)).all()) supprimer(t, 'fraisPaiement', c.id, qui, `Paiement délié de « ${f.nom} »`)
  supprimer(t, 'fraisBien', id, qui, `Frais du ${f.bienId} retiré : ${f.nom}`)
}

export function compteDeResultat(t: BD, bienId: string, aujourdhui?: string): CompteDeResultat | null {
  const p = bornes(t, aujourdhui)
  const b = t.select().from(s.bien).where(eq(s.bien.id, bienId)).get()
  if (!p || !b) return null
  // Un bien en partie habité (le duplex) : seule la part louée des frais communs entre au compte de résultat.
  const part = b.proRataLocatif > 0 ? b.proRataLocatif / 10_000 : 1
  const tous = operationsEntre(t, p.de, p.a)
  // Les frais du bien d'abord : leurs paiements, reconnus par leur texte, ne sont comptés qu'une fois, sous le frais.
  const frais = compterFrais(t, bienId, tous, part)
  const habite = part < 1
  const electricite = (o: OpA) => habite && estDepense(o.nature) && estElectricite(o.description, o.marchandNom, o.categorieNom)
  const fraisHors = (f: LigneFrais) => habite && estElectricite(f.nom, f.motif)
  const duBien = tous.filter((o) => o.bien === bienId && !frais.vus.has(o.id))
  const ops = duBien.filter((o) => !electricite(o))
  const lien = (f: Parameters<typeof lienOperations>[0]) => lienOperations({ du: p.debut, au: p.fin, bien: bienId, ...f })
  const horsOps = duBien.filter(electricite)
  const hors: CompteDeResultat['hors'] = [
    ...(horsOps.length ? [{ cle: 'hors-electricite', nom: 'Électricité (vos étages)', categorie: horsOps[0].categorieNom, cents: -horsOps.reduce((x, o) => x + o.montantCents, 0), n: horsOps.length, raison: RAISON_ELECTRICITE, lien: lien({ categorie: horsOps[0].categorieId ?? 'aucune' }) }] : []),
    ...frais.lignes.filter((f) => fraisHors(f) && f.cents !== 0).map((f) => ({ cle: `frais-${f.id}`, nom: f.nom, categorie: null, cents: part > 0 ? Math.round(f.cents / part) : f.cents, n: f.n, raison: RAISON_ELECTRICITE })),
  ]
  const regrouper = (liste: OpA[], signe: 1 | -1, facteur: number, parCategorie: boolean) => {
    const par = new Map<string, Source>()
    for (const o of liste) {
      const k = parCategorie ? o.categorieId ?? 'sans-categorie' : `${o.categorieId}|${cleSource(o)}`
      const x = par.get(k) ?? {
        cle: k,
        nom: parCategorie ? o.categorieNom ?? 'À classer' : o.marchandNom ?? o.description,
        categorie: o.categorieNom,
        cents: 0,
        n: 0,
        lien: parCategorie ? lien({ categorie: o.categorieId ?? 'aucune' }) : lien({ categorie: o.categorieId ?? 'aucune', nature: 'revenu', marchand: o.marchandId }),
      }
      x.cents += Math.round(signe * o.montantCents * facteur)
      x.n++
      par.set(k, x)
    }
    return [...par.values()].filter((x) => x.cents !== 0).sort((a, c) => c.cents - a.cents)
  }
  const revs = ops.filter((o) => estRevenu(o.nature))
  const deps = ops.filter((o) => estDepense(o.nature) || o.nature === 'remboursement')
  const revenusL = regrouper(revs, 1, 1, false)
  const depensesL: CompteDeResultat['depenses'] = [
    ...regrouper(deps, -1, part, true).map((x) => ({ ...x, origine: 'releves' as const })),
    ...frais.lignes.filter((f) => f.cents !== 0 && !fraisHors(f)).map((f) => ({ cle: `frais-${f.id}`, nom: f.nom, categorie: null, cents: f.cents, n: f.n, origine: f.origine })),
  ].sort((a, c) => c.cents - a.cents)
  // Airbnb verse net de ses frais : avec son rapport, ses frais reviennent aux revenus (bruts) et deviennent une dépense.
  const airbnb = bienId === 'chalet' ? fraisAirbnb(t, p.de, p.a) : null
  if (airbnb && airbnb.fraisCents > 0) {
    revenusL.push({ cle: 'airbnb-frais', nom: 'Frais Airbnb retenus avant le versement', categorie: null, cents: airbnb.fraisCents, n: airbnb.n })
    revenusL.sort((a, c) => c.cents - a.cents)
    depensesL.push({ cle: 'airbnb-frais', nom: 'Frais de service Airbnb', categorie: null, cents: airbnb.fraisCents, n: airbnb.n, origine: 'rapport' })
    depensesL.sort((a, c) => c.cents - a.cents)
  }
  const totalDeclare = frais.lignes.filter((f) => f.origine === 'declare' && !fraisHors(f)).reduce((x, f) => x + f.cents, 0)
  const totalRevenus = revenusL.reduce((x, r) => x + r.cents, 0)
  const totalDepenses = depensesL.reduce((x, r) => x + r.cents, 0)
  const capital = Math.round(-ops.filter((o) => o.nature === 'capital' && o.montantCents < 0 && (COMPTES_DU_FLUX as readonly string[]).includes(o.typeCompte)).reduce((x, o) => x + o.montantCents, 0) * part)
  const ev = t.select().from(s.evaluation).where(eq(s.evaluation.bienId, bienId)).orderBy(desc(s.evaluation.date)).limit(1).get()
  const ids = ops.map((o) => o.id)
  const interetsEstimes = ids.length
    ? (t.select({ n: sql<number>`count(*)` }).from(s.operation).where(and(inArray(s.operation.id, ids), eq(s.operation.regleId, 'estimation'))).get()?.n ?? 0) > 0
    : false
  return {
    bien: { id: b.id, nom: b.nom, proRata: part, valeur: ev ? { cents: ev.valeurCents, date: ev.date, source: ev.source } : null },
    periode: { debut: p.debut, fin: p.fin },
    mesure: mesure(p, tous.map((o) => mois(o.dateOperation))),
    revenus: revenusL,
    depenses: depensesL,
    totalRevenus,
    totalDepenses,
    resultat: totalRevenus - totalDepenses,
    capital,
    auComptant: totalRevenus - totalDepenses - capital,
    parMois: p.mois.map((m) => ({ mois: m, cents: revs.filter((o) => mois(o.dateOperation) === m).reduce((x, o) => x + o.montantCents, 0) })),
    interetsEstimes,
    proRataApplique: part < 1,
    frais: frais.lignes,
    totalDeclare,
    airbnb,
    hors,
  }
}

/** L'objectif de revenu net d'un bien (par an), entré dans l'app. */
export function objectifBien(t: BD, bienId: string): number | null {
  const r = t.select().from(s.parametre).where(eq(s.parametre.cle, `objectif-${bienId}`)).get()
  const v = r ? Number(r.valeur) : NaN
  return Number.isFinite(v) && v > 0 ? v : null
}
export function enregistrerObjectif(t: BD, bienId: string, cents: number | null, qui: Qui) {
  const cle = `objectif-${bienId}`
  const deja = t.select().from(s.parametre).where(eq(s.parametre.cle, cle)).get()
  if (cents == null) {
    if (deja) supprimer(t, 'parametre', cle, qui, `Objectif retiré : ${bienId}`)
    return
  }
  const resume = `Objectif net du ${bienId} : ${(cents / 100).toFixed(0)} $ par an`
  if (deja) modifier(t, 'parametre', cle, { valeur: cents }, qui, resume)
  else creer(t, 'parametre', { cle, valeur: cents }, qui, resume)
}

// Valeur nette ----------------------------------------------------------------------------------------------

export type ValeurNette = { points: ValeurAu[]; variation: number; reconstitue: boolean }

/** La valeur nette à la fin de chacun des 12 derniers mois complets (et la veille du premier). */
export function historiqueValeurNette(t: BD = base(), aujourdhui?: string): ValeurNette | null {
  const p = bornes(t, aujourdhui)
  if (!p) return null
  const points = [valeurAu(t, p.veille), ...p.mois.map((m) => valeurAu(t, finDuMois(m)))]
  return { points, variation: points[points.length - 1].nette - points[0].nette, reconstitue: points.some((x) => x.immobilierEstime || x.sansSolde.length > 0) }
}

// Dettes ----------------------------------------------------------------------------------------------------

export type Dette = {
  compteId: string
  nom: string
  type: string
  derniers4: string | null
  solde: number
  soldeLe: string
  taux: number | null
  typeTaux: string | null
  paiementParMois: number | null
  finTerme: string | null
  limite: number | null
  interetsAn: number | null
  /** Le bien que la dette a financé (toiture du duplex, chalet). */
  bienId: string | null
}
export type Reco = { titre: string; detail: string; economieAn: number | null; lien?: string }
export type Dettes = {
  dettes: Dette[]
  total: number
  interetsAn: number
  interets12Mois: number
  interetsEstimes: boolean
  paiementsParMois: number
  prochainRenouvellement: Dette | null
  marges: { compteId: string; nom: string; points: { date: string; cents: number | null }[]; parMois: number | null }[]
  recommandations: Reco[]
  /** Les 12 mois des intérêts payés. */
  periode: { debut: string; fin: string } | null
}

export function dettes(t: BD = base(), aujourdhui = aujourdhuiIso()): Dettes {
  const lignes = t
    .select({ c: s.compte, d: s.dette })
    .from(s.compte)
    .leftJoin(s.dette, eq(s.dette.compteId, s.compte.id))
    .where(and(eq(s.compte.actif, true), inArray(s.compte.type, [...TYPES_DETTE])))
    .all()
  const res: Dette[] = []
  for (const { c, d } of lignes) {
    const so = t.select().from(s.solde).where(eq(s.solde.compteId, c.id)).orderBy(desc(s.solde.date)).limit(1).get()
    if (!so || so.soldeCents >= 0) continue
    const du = -so.soldeCents
    res.push({
      compteId: c.id,
      nom: c.nom,
      type: c.type,
      derniers4: c.derniers4,
      solde: du,
      soldeLe: so.date,
      taux: d?.taux ?? null,
      typeTaux: d?.typeTaux ?? null,
      paiementParMois: d?.paiementCents ? parMois(d.paiementCents, d.frequence) : null,
      finTerme: d?.finTerme ?? null,
      limite: d?.limiteCents ?? null,
      // Une carte payée chaque mois ne porte pas d'intérêts : seules les dettes à taux en portent.
      interetsAn: d?.taux != null && c.type !== 'carte' ? Math.round((du * d.taux) / 100) : null,
      bienId: c.bienId,
    })
  }
  // Les cartes, payées chaque mois, ferment la liste ; les autres vont de la plus chère à la moins chère.
  res.sort((a, b) => Number(a.type === 'carte') - Number(b.type === 'carte') || (b.taux ?? -1) - (a.taux ?? -1) || b.solde - a.solde)
  const p = bornes(t, aujourdhui)
  const ops = p ? operationsEntre(t, p.de, p.a) : []
  const interets12Mois = -ops.filter((o) => o.nature === 'interets').reduce((x, o) => x + o.montantCents, 0)
  const interetsEstimes = p
    ? (t.select({ n: sql<number>`count(*)` }).from(s.operation).where(and(eq(s.operation.regleId, 'estimation'), gte(s.operation.dateOperation, p.de))).get()?.n ?? 0) > 0
    : false
  const prochain = res.filter((x) => x.finTerme && x.finTerme >= aujourdhui).sort((a, b) => a.finTerme!.localeCompare(b.finTerme!))[0] ?? null
  const marges = p
    ? t
        .select()
        .from(s.compte)
        .where(and(eq(s.compte.type, 'marge'), eq(s.compte.actif, true)))
        .all()
        .map((c) => {
          const points = [{ date: p.veille, cents: soldeAu(t, c.id, p.veille) }, ...p.mois.map((m) => ({ date: finDuMois(m), cents: soldeAu(t, c.id, finDuMois(m)) }))]
          const a = points[0].cents
          const z = points[points.length - 1].cents
          return { compteId: c.id, nom: c.nom, points, parMois: a != null && z != null ? Math.round((a - z) / 12) : null }
        })
        .filter((m) => m.points.some((x) => x.cents != null && x.cents !== 0))
    : []
  // Recommandations à règles écrites : rembourser une dette chère avec une source à moins de 5 %, renouvellement proche.
  const recommandations: Reco[] = []
  const source = res.filter((x) => x.type === 'marge' && x.taux != null && x.taux < 5).sort((a, b) => a.taux! - b.taux!)[0]
  const biensLoues = new Set(t.select().from(s.bien).all().filter((b) => b.proRataLocatif > 0 || b.id === 'chalet').map((b) => b.id))
  for (const x of res) {
    if (!source || x === source || x.taux == null || x.taux <= 8 || x.type === 'carte') continue
    const place = source.limite != null ? source.limite - source.solde : null
    recommandations.push({
      titre: `Rembourser ${x.nom} (${virgule(x.taux)} %) avec ${source.nom} (${virgule(source.taux!)} %)`,
      detail:
        (place != null && place < x.solde ? `La limite de ${source.nom} ne laisse que ${montant(place)} de place : un remboursement partiel.` : 'Même dette, moins d’intérêts. Vérifiez qu’il n’y a pas de pénalité de remboursement anticipé.') +
        // Une dette qui a financé un bien loué : l'emprunt de remplacement doit rester à part pour que ses intérêts restent déductibles.
        (x.bienId && biensLoues.has(x.bienId) ? ` Empruntez dans un sous-compte à part ou une marge inutilisée, pas dans la marge de tous les jours : l’emprunt reste lié au ${x.bienId}, et la part louée de ses intérêts reste déductible.` : ''),
      economieAn: Math.round((Math.min(x.solde, place ?? x.solde) * (x.taux - source.taux!)) / 100),
    })
  }
  if (prochain && jours(aujourdhui, prochain.finTerme!) <= 60)
    recommandations.push({ titre: `Comparer les offres avant le renouvellement de ${prochain.nom}`, detail: `Le terme finit le ${dateCourte(prochain.finTerme!)} : un point de pourcentage d’écart vaut environ ${montant(Math.round(prochain.solde / 100))} par an.`, economieAn: null })
  return {
    dettes: res,
    total: res.reduce((x, d) => x + d.solde, 0),
    interetsAn: res.reduce((x, d) => x + (d.interetsAn ?? 0), 0),
    interets12Mois,
    interetsEstimes,
    paiementsParMois: res.reduce((x, d) => x + (d.paiementParMois ?? 0), 0),
    prochainRenouvellement: prochain,
    marges,
    recommandations,
    periode: p ? { debut: p.debut, fin: p.fin } : null,
  }
}

const virgule = (n: number) => String(n).replace('.', ',')
