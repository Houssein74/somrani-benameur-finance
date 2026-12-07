// La base du simulateur, tirée de vos relevés (12 derniers mois complets, derniers soldes, dettes) et de vos
// hypothèses saisies dans l'app (dates, rentes, rôles des sources de revenus). Rien de la famille dans le code :
// les hypothèses vivent dans la table parametre, sous « simulateur.hypotheses ».
import { and, desc, eq, gte, inArray, isNull, ne } from 'drizzle-orm'
import type { BD } from '../db'
import * as s from '../db/schema'
import { creer, modifier, type Qui } from '../journal'
import { compteDeResultat, operationsEntre, parMois } from '../analyses'
import { finDuMois, moisSuivant, periode } from '../ensemble'
import { depensesParCategorieEtMois, estRevenu } from '../ledger/definitions'
import { REGLES_REVUE, type Base, type Courbe, type Params, type Regles } from './moteur'
import { economiesAbonnements } from '../mesures'
import { parametreAnnuel } from '../parametres-annuels'
import { flux as fluxDe } from '../ledger/definitions'
import { valeurAu } from '../analyses'

export const ROLES = {
  bn: 'Salaire de la personne 1',
  mcgill: 'Autre travail de la personne 1',
  hec: 'Salaire de la personne 2',
  chalet: 'Location du chalet',
  loyer: 'Loyer du duplex',
  alloc: 'Allocations familiales',
  impot: 'Remboursements d’impôt',
  autres: 'Autres revenus',
  ignorer: 'Ne pas compter (exceptionnel)',
} as const
export type Role = keyof typeof ROLES

export const ROLES_DETTE = { duplex: 'Hypothèque du duplex', chalet: 'Hypothèque du chalet', marge: 'Marge de crédit', courtage: 'Marge d’un compte de courtage', pret: 'Prêt', ignorer: 'Ne pas compter' } as const
export type RoleDette = keyof typeof ROLES_DETTE

/** Ce que vous entrez une fois : rien de cela n'est dans vos relevés. Montants en dollars. */
export type Hypotheses = {
  /** `retraiteAge` : l'âge de retraite visé (mise en route) ; absent, 65 ans. */
  h: { nom: string; naissance: string; serviceA65: number; membre: string; retraiteAge?: number }
  /** Naissance de la personne 2 (AAAA-MM) : fixe l'année de ses 65 ans (rentes.d65). */
  d: { nom: string; membre: string; naissance?: string }
  /** Rôle de chaque source de revenu (clé de la source), et motifs qui proposent un rôle d'après le texte du dépôt. */
  roles: Record<string, Role>
  rolesParMotif: { motif: string; role: Role }[]
  rolesDettes: Record<string, RoleDette>
  moisBoni: number
  allocFin: string
  reeeFinAn: number
  rsu: { mois: string; net: number }[]
  rentes: { bn65: number; hRed: number; rrqH: number; psvH: number; dRrq: number; dPsv: number; dDep: number; d65: number; hecPre: Courbe; hecPost: Courbe; autreH?: number; cotRegH?: number }
  chaletCout: number | null
  courtageTaux: number
  anFin: number
  /** Les études de chaque enfant : prénom, première année (septembre), nombre d'années, coût par an (dollars
   *  d'aujourd'hui ; absent : la dépense d'études mesurée sur 12 mois, partagée entre les enfants aux études). */
  etudes: { nom: string; debut: number; annees: number; coutAn?: number }[]
  /** Règles des régimes de retraite (brochures et relevés) : voir LIBELLES_HYPOTHESES pour les libellés et les sources. */
  regimes: { bnIndex: number; bnReductionConjoint: number; rrumAvant2025: number; rrumDepuis2025: number; rrumPartAvant2025: number | null }
  /** Fiscalité simplifiée de la projection (%). */
  fiscal: { gainPart: number; gainTaux: number; impotRetraite: number }
  /** Jusqu'où projeter (âge du plus jeune des deux) et l'âge auquel les conseils jugent les options. */
  horizon: { finAge: number; esperanceVie: number }
  /** Un grand achat prévu (mise en route) : l'année et le montant en dollars d'aujourd'hui ; absent, aucun. */
  achat?: { an: number; montant: number } | null
}

export const HYPOTHESES_VIDES: Hypotheses = {
  h: { nom: 'Personne 1', naissance: '', serviceA65: 25, membre: 'houssein' },
  d: { nom: 'Personne 2', membre: 'ferdaous', naissance: '' },
  roles: {},
  rolesParMotif: [],
  rolesDettes: {},
  moisBoni: 1,
  allocFin: '',
  reeeFinAn: 0,
  rsu: [],
  rentes: { bn65: 0, hRed: 0, rrqH: 0, psvH: 0, dRrq: 0, dPsv: 0, dDep: 0, d65: 0, hecPre: [], hecPost: [] },
  chaletCout: null,
  courtageTaux: 0,
  anFin: 2055,
  etudes: [],
  regimes: { bnIndex: 0, bnReductionConjoint: 0, rrumAvant2025: 2, rrumDepuis2025: 1.5, rrumPartAvant2025: null },
  fiscal: { gainPart: 50, gainTaux: 53.31, impotRetraite: 28 },
  horizon: { finAge: 95, esperanceVie: 90 },
}

/** Taux d'indexation du RRUM quand la part du service d'avant 2025 est inconnue : à confirmer sur le relevé. */
export const RRUM_TAUX_INCONNU = 1.75

/** L'indexation de la rente du RRUM : chaque taux selon la part de service de sa tranche ; 1,75 % si la part est inconnue. */
export function indexationRrum(r: Hypotheses['regimes']): { taux: number; aConfirmer: boolean } {
  if (r.rrumPartAvant2025 == null) return { taux: RRUM_TAUX_INCONNU, aConfirmer: true }
  const part = Math.min(100, Math.max(0, r.rrumPartAvant2025)) / 100
  return { taux: Math.round((part * r.rrumAvant2025 + (1 - part) * r.rrumDepuis2025) * 1000) / 1000, aConfirmer: false }
}

const CLE = 'simulateur.hypotheses'

export function lireHypotheses(t: BD): Hypotheses {
  const r = t.select().from(s.parametre).where(eq(s.parametre.cle, CLE)).get()
  const v = (r?.valeur ?? {}) as Partial<Hypotheses>
  // Sans prénom enregistré, celui du membre de l'app (Réglages), jamais « Personne 1 ».
  const nomDe = (id: string, defaut: string) => t.select({ nom: s.membre.nom }).from(s.membre).where(eq(s.membre.id, id)).get()?.nom || defaut
  const h = { ...HYPOTHESES_VIDES.h, ...v.h }
  const d = { ...HYPOTHESES_VIDES.d, ...v.d }
  if (h.nom === HYPOTHESES_VIDES.h.nom) h.nom = nomDe(h.membre, h.nom)
  if (d.nom === HYPOTHESES_VIDES.d.nom) d.nom = nomDe(d.membre, d.nom)
  return {
    ...HYPOTHESES_VIDES,
    ...v,
    h,
    d,
    rentes: { ...HYPOTHESES_VIDES.rentes, ...v.rentes },
    regimes: { ...HYPOTHESES_VIDES.regimes, ...v.regimes },
    fiscal: { ...HYPOTHESES_VIDES.fiscal, ...v.fiscal },
    horizon: { ...HYPOTHESES_VIDES.horizon, ...v.horizon },
  }
}

export function ecrireHypotheses(t: BD, h: Hypotheses, qui: Qui, resume = 'Ce que la projection suppose : modifié') {
  const deja = t.select().from(s.parametre).where(eq(s.parametre.cle, CLE)).get()
  if (deja) modifier(t, 'parametre', CLE, { valeur: h }, qui, resume)
  else creer(t, 'parametre', { cle: CLE, valeur: h }, qui, resume)
}

const dollars = (cents: number) => cents / 100
const cleSource = (o: { marchandId: string | null; description: string }) => o.marchandId ?? o.description.toUpperCase().replace(/[0-9#*/.-]+/g, ' ').replace(/\s+/g, ' ').trim()
const ROLE_DE_CATEGORIE: Record<string, Role> = { loyer: 'loyer', 'location-chalet': 'chalet', 'impot-retour': 'impot', youtube: 'autres', 'placements-revenu': 'autres', 'vente-biens': 'ignorer' }
const mediane = (xs: number[]) => {
  const v = [...xs].sort((a, b) => a - b)
  const m = Math.floor(v.length / 2)
  return v.length ? (v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2) : 0
}

export type SourceRevenu = {
  cle: string
  nom: string
  categorie: string | null
  role: Role
  /** Le rôle vient de vous (et non d'une proposition par catégorie ou par motif). */
  choisi: boolean
  total: number
  regulier: number
  /** Les gros dépôts isolés. `contientPaie` : il tombe à la place d'une paie attendue ; `cents` est alors sans cette paie. */
  exceptionnels: { date: string; cents: number; contientPaie?: boolean }[]
  /** Le rythme actuel, par an : la médiane des 6 dernières paies ordinaires fois le nombre de jours de paie ordinaire sur
   *  12 mois (une paie versée avec un dépôt exceptionnel compte). Null s'il y a moins de 12 dépôts. */
  rythme: number | null
  /** Nombre de jours de paie ordinaire retenus sur la période (avant annualisation). */
  joursPaie: number
  /** La paie habituelle (médiane des 6 dernières paies ordinaires), en cents. */
  paieHabituelle: number
  /** La source couvre moins de 12 mois : son rythme est annualisé sur la durée couverte (en mois). */
  moisCouverts: number | null
}

const JOUR_MS = 86_400_000
const ecartJours = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / JOUR_MS)

export type AnalyseDepots = {
  exceptionnels: { date: string; cents: number; contientPaie: boolean }[]
  reguliers: { date: string; cents: number }[]
  /** Écart habituel entre deux paies ordinaires (jours) ; null avec moins de deux paies. */
  cadence: number | null
  joursPaie: number
  paieHabituelle: number
  rythme: number | null
  moisCouverts: number | null
}

/**
 * Les dépôts d'une source sur la période [debut, fin] (AAAA-MM-JJ) : un dépôt plus d'une fois et demie au-dessus de la
 * médiane est isolé (boni, unités d'actions). Quand un dépôt isolé tombe à la place d'une paie attendue (aucune paie
 * ordinaire à 3 jours près, alors que la cadence en attend une), il contient une paie : ce jour compte comme jour de paie
 * et une paie habituelle sort de son montant. Le rythme annuel = paie habituelle × jours de paie ordinaire ; une source
 * qui commence en cours de période est annualisée sur la durée couverte.
 */
export function analyserDepots(liste: { date: string; cents: number }[], debut: string, fin: string, paie = true): AnalyseDepots {
  const ops = [...liste].sort((a, b) => a.date.localeCompare(b.date))
  const med = mediane(ops.map((o) => o.cents))
  const estExc = (o: { cents: number }) => ops.length >= 6 && o.cents > med * 1.5
  const reguliers = ops.filter((o) => !estExc(o))
  const dates = [...new Set(reguliers.map((o) => o.date))]
  const cadence = dates.length >= 2 ? mediane(dates.slice(1).map((d, i) => ecartJours(dates[i], d))) : null
  const paieAutour = (date: string) => {
    const avant = reguliers.filter((o) => o.date <= date && ecartJours(o.date, date) <= 60)
    return Math.round(mediane((avant.length ? avant : reguliers).slice(-3).map((o) => o.cents)))
  }
  const exceptionnels = ops.filter(estExc).map((o) => {
    let contientPaie = false
    if (paie && cadence && cadence <= 35 && !reguliers.some((r) => Math.abs(ecartJours(r.date, o.date)) <= 3)) {
      const avant = dates.filter((d) => d < o.date).at(-1)
      const apres = dates.find((d) => d > o.date)
      const attendu = (avant && Math.abs(ecartJours(avant, o.date) - cadence) <= 3) || (apres && Math.abs(ecartJours(o.date, apres) - cadence) <= 3)
      const trou = avant && apres ? ecartJours(avant, apres) >= 1.5 * cadence : true
      contientPaie = Boolean(attendu && trou)
    }
    return { date: o.date, cents: contientPaie ? o.cents - paieAutour(o.date) : o.cents, contientPaie }
  })
  const joursPaie = new Set([...dates, ...exceptionnels.filter((e) => e.contientPaie).map((e) => e.date)]).size
  const paieHabituelle = Math.round(mediane(reguliers.slice(-6).map((o) => o.cents)))
  // Une source qui commence en cours de période : annualisée sur la durée couverte (un intervalle de paie avant le premier dépôt).
  const premier = ops[0]?.date
  const partiel = premier && cadence ? ecartJours(debut, premier) > 1.5 * cadence : false
  const dernier = ops.at(-1)?.date
  const jusqua = dernier && cadence && ecartJours(dernier, fin) < cadence ? ecartJours(premier!, dernier) : ecartJours(premier ?? fin, fin)
  const couverts = partiel ? Math.min(365, jusqua + cadence!) : 365
  const rythme = ops.length >= 12 && reguliers.length >= 6 ? Math.round((paieHabituelle * joursPaie * 365) / couverts) : null
  return { exceptionnels, reguliers, cadence, joursPaie, paieHabituelle, rythme, moisCouverts: partiel ? Math.round((couverts / 365) * 120) / 10 : null }
}

/** Les sources de revenus des 12 derniers mois, avec leur rôle et la part régulière (les gros dépôts isolés à part). */
export function sourcesRevenus(t: BD, h: Hypotheses, aujourdhui?: string): SourceRevenu[] {
  const p = periode(t, aujourdhui)
  if (!p) return []
  const ops = operationsEntre(t, `${p.debut}-01`, finDuMois(p.fin)).filter((o) => estRevenu(o.nature) && o.montantCents > 0)
  const par = new Map<string, typeof ops>()
  for (const o of ops) {
    const k = cleSource(o)
    par.set(k, [...(par.get(k) ?? []), o])
  }
  return [...par.entries()]
    .map(([cle, liste]) => {
      const dernier = liste[liste.length - 1]
      const parMotif = h.rolesParMotif.find((m) => m.motif && liste.some((o) => o.description.toUpperCase().includes(m.motif.toUpperCase())))?.role
      const role: Role = h.roles[cle] ?? parMotif ?? ROLE_DE_CATEGORIE[dernier.categorieId ?? ''] ?? (dernier.categorieId === 'paie' ? 'bn' : 'autres')
      const a = analyserDepots(liste.map((o) => ({ date: o.dateOperation, cents: o.montantCents })), `${p.debut}-01`, finDuMois(p.fin), ['bn', 'hec', 'mcgill'].includes(role))
      const total = liste.reduce((x, o) => x + o.montantCents, 0)
      return {
        cle, nom: dernier.marchandNom ?? dernier.description, categorie: dernier.categorieNom, role, choisi: cle in h.roles, total,
        regulier: total - a.exceptionnels.reduce((x, e) => x + e.cents, 0),
        exceptionnels: a.exceptionnels, rythme: a.rythme, joursPaie: a.joursPaie, paieHabituelle: a.paieHabituelle, moisCouverts: a.moisCouverts,
      }
    })
    .sort((a, b) => b.total - a.total)
}

export type DetteSource = { compteId: string; nom: string; type: string; role: RoleDette; solde: number; paiement: number; paiementVu: boolean; taux: number | null; typeTaux: 'fixe' | 'variable' | null; finTerme: string | null; bienId: string | null }

const sansAccents = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/**
 * Le paiement d'une dette lu sur les relevés, ramené au mois, quand il n'est pas entré dans Réglages › Comptes.
 * D'abord les lignes de capital du prêt (Tout-En-Un) : le paiement entier est celui du compte qui paie, apparié
 * le même jour. Sinon le texte de ses paiements (motif). La médiane des 4 derniers ; le rythme vient de l'écart
 * médian entre eux (aux deux semaines, à la semaine, sinon au mois). Rien de trouvé : 0.
 */
export function paiementObserve(t: BD, compteId: string, motif: string | null, depuis: string): number {
  const vus: { date: string; cents: number }[] = []
  const capitaux = t.select().from(s.operation).where(and(eq(s.operation.compteId, compteId), eq(s.operation.categorieId, 'capital'), gte(s.operation.dateOperation, depuis))).all().filter((o) => o.montantCents > 0 && o.groupeTransfert)
  const groupes = [...new Set(capitaux.map((o) => o.groupeTransfert!))]
  if (groupes.length) {
    const autres = t.select().from(s.operation).where(and(inArray(s.operation.groupeTransfert, groupes), ne(s.operation.compteId, compteId))).all()
    for (const o of autres) {
      const parent = o.parentId ? t.select().from(s.operation).where(eq(s.operation.id, o.parentId)).get() : undefined
      const cents = -(parent?.montantCents ?? o.montantCents)
      if (cents > 0) vus.push({ date: o.dateOperation, cents })
    }
  }
  if (!vus.length && motif?.trim()) {
    const m = sansAccents(motif.trim())
    const ops = t.select().from(s.operation).where(and(isNull(s.operation.parentId), gte(s.operation.dateOperation, depuis), inArray(s.operation.statut, ['actif', 'ventile']))).all()
    for (const o of ops) if (o.montantCents < 0 && o.compteId !== compteId && sansAccents(o.descriptionMasquee ?? '').includes(m)) vus.push({ date: o.dateOperation, cents: -o.montantCents })
  }
  if (!vus.length) return 0
  const der = vus.sort((a, b) => a.date.localeCompare(b.date)).slice(-4)
  const med = (xs: number[]) => {
    const v = [...xs].sort((a, b) => a - b)
    return v.length % 2 ? v[(v.length - 1) / 2] : Math.round((v[v.length / 2 - 1] + v[v.length / 2]) / 2)
  }
  const montant = med(der.map((x) => x.cents))
  const ecarts = der.slice(1).map((x, i) => (Date.parse(x.date) - Date.parse(der[i].date)) / 86_400_000)
  const ecart = ecarts.length ? med(ecarts) : 30
  return parMois(montant, ecart <= 9 ? 'hebdomadaire' : ecart <= 18 ? 'aux_deux_semaines' : null)
}

export function dettesSources(t: BD, h: Hypotheses, aujourdhui?: string): DetteSource[] {
  const fin = aujourdhui ?? t.select({ d: s.operation.dateOperation }).from(s.operation).orderBy(desc(s.operation.dateOperation)).limit(1).get()?.d ?? new Date().toISOString().slice(0, 10)
  const depuis = new Date(Date.parse(`${fin}T12:00:00Z`) - 120 * 86_400_000).toISOString().slice(0, 10)
  const lignes = t.select({ c: s.compte, d: s.dette }).from(s.compte).leftJoin(s.dette, eq(s.dette.compteId, s.compte.id)).where(eq(s.compte.actif, true)).all()
  const res: DetteSource[] = []
  for (const { c, d } of lignes) {
    const so = t.select().from(s.solde).where(eq(s.solde.compteId, c.id)).orderBy(desc(s.solde.date)).limit(1).get()
    if (!so || so.soldeCents >= 0) continue
    const defaut: RoleDette = c.type === 'hypotheque' ? (c.bienId === 'chalet' ? 'chalet' : 'duplex') : c.type === 'marge' ? 'marge' : c.type === 'pret' ? 'pret' : c.type === 'courtage' ? 'courtage' : 'ignorer'
    const entre = d?.paiementCents ? parMois(d.paiementCents, d.frequence) : 0
    const vu = entre || !['hypotheque', 'pret'].includes(c.type) ? 0 : paiementObserve(t, c.id, d?.motifPaiement ?? null, depuis)
    res.push({ compteId: c.id, nom: c.nom, type: c.type, role: h.rolesDettes[c.id] ?? defaut, solde: -so.soldeCents, paiement: entre || vu, paiementVu: !entre && vu > 0, taux: d?.taux ?? null, typeTaux: d?.typeTaux ?? (c.type === 'marge' ? 'variable' : null), finTerme: d?.finTerme ?? null, bienId: c.bienId })
  }
  return res.sort((a, b) => b.solde - a.solde)
}

export type Manque = { champ: string; texte: string }
/**
 * Ce qui a été mesuré sur les 12 mois, en dollars par an, pour le passage des mesures au budget (pontBudget) : la somme
 * paies + boni + exceptionnels + autresRevenus − depenses − dettes − interetsMarge − epargne + autres = flux.
 */
export type Mesure = {
  debut: string
  fin: string
  flux: number
  paies: number
  boni: number
  exceptionnels: number
  autresRevenus: number
  depenses: number
  dettes: number
  interetsMarge: number
  epargne: number
  autres: number
  /** La dépense d'études reconnue sur 12 mois (frais de scolarité, cégep, université), comprise dans `depenses`. */
  etudes: number
  margeCompteId: string | null
}
export type BaseConstruite = { base: Base; params: Params; manques: Manque[]; sources: SourceRevenu[]; dettes: DetteSource[]; hypotheses: Hypotheses; mesure: Mesure }

/** Les dépenses reconnues comme des études, d'après leur texte (scolarité, cégep, université, collège). */
export const MOTIFS_ETUDES = /SCOLARIT|UNIVERSIT|C[EÉ]GEP|COLL[EÈ]GE|TUITION|[EÉ]TUDES/i

/** La part de chaque mois de l'année (janvier d'abord) dans une dépense ; un mois incomplet prend la moyenne des complets. */
export function profilMensuel(parMois: Map<string, number> | undefined, mois: string[], complets: Set<string>): number[] {
  const v = mois.map((m) => Math.max(0, parMois?.get(m) ?? 0))
  const ok = mois.map((m, i) => (complets.has(m) ? v[i] : null)).filter((x): x is number => x != null)
  const moy = ok.length ? ok.reduce((a, x) => a + x, 0) / ok.length : 0
  const parMoisAn = Array.from({ length: 12 }, () => 0)
  mois.forEach((m, i) => (parMoisAn[Number(m.slice(5, 7)) - 1] += complets.has(m) ? v[i] : moy))
  const tot = parMoisAn.reduce((a, x) => a + x, 0)
  return tot > 0 ? parMoisAn.map((x) => x / tot) : parMoisAn.map(() => 1 / 12)
}

/** Construit la base et les leviers par défaut ; dit ce qui manque pour une projection honnête. */
export function construireBase(t: BD, aujourdhui?: string): BaseConstruite | null {
  const p = periode(t, aujourdhui)
  if (!p) return null
  const h = lireHypotheses(t)
  const manques: Manque[] = []
  const debut = moisSuivant(p.fin)
  const [a0, m0] = debut.split('-').map(Number)
  const tDe = (mois: string) => {
    const [a, m] = mois.split('-').map(Number)
    return a * 12 + (m - 1) - (a0 * 12 + (m0 - 1))
  }
  // Revenus : la part régulière de chaque source, par rôle ; le boni est le gros dépôt du mois du boni.
  const sources = sourcesRevenus(t, h, aujourdhui)
  const revenus = { bn: 0, boni: 0, mcgill: 0, hec: 0, chalet: 0, loyer: 0, alloc: 0, impot: 0, autres: 0 }
  const m = { paies: 0, boni: 0, exceptionnels: 0, autresRevenus: 0 }
  for (const x of sources) {
    const exc = x.exceptionnels.reduce((a, e) => a + e.cents, 0)
    if (x.role === 'ignorer') {
      m.exceptionnels += x.total
      continue
    }
    if (x.role === 'bn' || x.role === 'hec' || x.role === 'mcgill') {
      // Les paies au rythme d'aujourd'hui ; le boni est le gros dépôt du mois du boni ; les autres gros dépôts
      // (unités d'actions) ne se répètent pas : ils viennent des hypothèses.
      const boni = x.role === 'bn' ? x.exceptionnels.filter((e) => Number(e.date.slice(5, 7)) === h.moisBoni).reduce((a, e) => a + e.cents, 0) : 0
      if (x.role === 'mcgill') revenus.mcgill += dollars(x.total)
      else revenus[x.role] += dollars(x.rythme ?? (x.role === 'bn' ? x.regulier : x.total))
      revenus.boni += dollars(boni)
      m.boni += boni
      m.exceptionnels += x.role === 'mcgill' ? 0 : exc - boni
      m.paies += x.role === 'mcgill' ? x.total : x.total - exc
      if (x.moisCouverts && x.role !== 'mcgill') manques.push({ champ: `couverture-${x.cle}`, texte: `« ${x.nom} » ne couvre que ${String(x.moisCouverts).replace('.', ',')} mois : son rythme annuel est extrapolé.` })
    } else {
      revenus[x.role] += dollars(x.total)
      m.autresRevenus += x.total
    }
  }
  if (!sources.some((x) => x.choisi) && !h.rolesParMotif.length) manques.push({ champ: 'roles', texte: `Dites à qui va chaque paie : sinon tout compte comme le salaire de ${h.h.nom}.` })
  if (p.moisMesures < 12) manques.push({ champ: 'mois-mesures', texte: `${p.moisMesures} mois de relevés sur 12 : la projection extrapole les paies et compte les dépenses de ces mois seulement.` })
  // Dépenses de vie : 12 mois mesurés par catégorie ; la cible est votre budget, sinon ce qui a été mesuré.
  const ops = operationsEntre(t, `${p.debut}-01`, finDuMois(p.fin))
  const parCat = depensesParCategorieEtMois(ops)
  const cats = t.select().from(s.categorie).where(and(eq(s.categorie.actif, true), eq(s.categorie.nature, 'depense'))).all()
  const budgets = new Map(t.select().from(s.budget).all().map((b) => [b.categorieId, b]))
  const total = (id: string) => dollars([...(parCat.get(id)?.values() ?? [])].reduce((a, v) => a + v, 0))
  const complets = new Set(p.couverture.filter((c) => c.etat === 'complet').map((c) => c.mois))
  // Vos mesures : un budget fixe la cible de sa catégorie ; sans budget, les abonnements arrêtés en sont retirés.
  const arretes = economiesAbonnements(t, ops)
  const depenses = [...cats.map((c) => ({ id: c.id, nom: c.nom })), { id: 'sans-categorie', nom: 'Dépenses pas encore classées' }]
    .map(({ id, nom }) => {
      const b = budgets.get(id)
      const mesure = Math.round(total(id))
      const sansAbos = Math.max(0, mesure - Math.round(dollars(arretes.get(id) ?? 0)))
      const cible = b ? Math.round(dollars(b.periode === 'mois' ? b.montantCents * 12 : b.montantCents)) : sansAbos
      const noteAbos = !b && sansAbos < mesure ? `Sans les abonnements que vous arrêtez : ${Math.round(mesure - sansAbos).toLocaleString('fr-CA')} $ par an de moins.` : undefined
      const profil = profilMensuel(parCat.get(id), p.mois, complets)
      if (id === 'sans-categorie') return { id, label: nom, base: mesure, cible, budget: Boolean(b), profil, note: `12 derniers mois : ${Math.round(mesure / 1000)} k$. Des achats réels sans catégorie (pas des virements) : Claude les classe par marchand dans Déposer › Classer, et ils rejoignent leurs catégories.` }
      return { id, label: nom, base: mesure, cible, budget: Boolean(b), profil, note: b ? `Votre budget : ${Math.round(dollars(b.montantCents)).toLocaleString('fr-CA')} $ ${b.periode === 'mois' ? 'par mois' : 'par an'}` : noteAbos }
    })
    .filter((d) => d.base > 0 || d.cible > 0)
  const sansCat = depenses.find((d) => d.id === 'sans-categorie')
  const totalDep = depenses.reduce((a, d) => a + d.base, 0)
  if (sansCat && sansCat.base > 0.05 * totalDep) manques.push({ champ: 'sans-categorie', texte: `${Math.round(sansCat.base / 1000)} k$ de dépenses des 12 derniers mois n’ont pas encore de catégorie : le budget les garde en un seul poste. Claude les classe par marchand (Déposer › Classer).` })
  const reee = dollars(-ops.filter((o) => o.nature === 'epargne' && o.montantCents < 0).reduce((a, o) => a + o.montantCents, 0))
  // Études : la dépense reconnue sur 12 mois est partagée entre les enfants aux études pendant la période ; la cadette
  // coûte comme l'aînée (décision du 6 déc.) quand aucun coût n'est entré.
  const etudesMesurees = dollars(-ops.filter((o) => (o.nature === 'depense' || o.nature === 'remboursement') && (!o.categorieId || o.categorieId === 'famille') && MOTIFS_ETUDES.test(o.description ?? '')).reduce((a, o) => a + o.montantCents, 0))
  const [anFinP, moisFinP] = p.fin.split('-').map(Number)
  const etudiait = (e: Hypotheses['etudes'][number]) => {
    const debutT = e.debut * 12 + 8
    const finT = (e.debut + e.annees) * 12 + 8
    const fin = anFinP * 12 + moisFinP - 1
    return debutT <= fin && fin < finT
  }
  const enCours = h.etudes.filter(etudiait)
  const coutDefaut = enCours.length ? Math.round(etudesMesurees / enCours.length) : Math.round(etudesMesurees)
  const etudes = h.etudes.map((e) => {
    const coutAn = e.coutAn ?? coutDefaut
    return { nom: e.nom, debut: e.debut, annees: e.annees, coutAn, mesureAn: etudiait(e) ? (e.coutAn != null && enCours.length ? Math.round(etudesMesurees / enCours.length) : coutAn) : 0 }
  })
  if (h.etudes.length && !etudes.some((e) => e.coutAn > 0)) manques.push({ champ: 'etudes-cout', texte: 'Aucune dépense d’études trouvée sur 12 mois : entrez le coût par an de chaque enfant (Mise en route › Études), sinon les études ne coûtent rien dans la projection.' })
  // Dettes, selon leur rôle.
  const ds = dettesSources(t, h, aujourdhui)
  const somme = (r: RoleDette, f: (d: DetteSource) => number) => ds.filter((d) => d.role === r).reduce((a, d) => a + f(d), 0)
  const pondere = (r: RoleDette) => {
    const x = ds.filter((d) => d.role === r && d.taux != null)
    const tot = x.reduce((a, d) => a + d.solde, 0)
    return tot ? x.reduce((a, d) => a + d.taux! * d.solde, 0) / tot : 0
  }
  for (const d of ds) if (d.role !== 'ignorer' && d.taux == null) manques.push({ champ: `taux-${d.compteId}`, texte: `Le taux de « ${d.nom} » manque (Réglages › Comptes).` })
  const chalet = ds.find((d) => d.role === 'chalet')
  if (chalet && !chalet.finTerme && chalet.typeTaux !== 'variable') manques.push({ champ: 'terme-chalet', texte: 'La fin du terme de l’hypothèque du chalet manque (Réglages › Comptes) : sans elle, elle est traitée comme un taux variable sans terme.' })
  for (const d of ds.filter((x) => (x.role === 'duplex' || x.role === 'chalet' || x.role === 'pret') && !x.paiement)) manques.push({ champ: `paiement-${d.compteId}`, texte: `Le paiement de « ${d.nom} » manque et aucun paiement n’a été trouvé sur vos relevés : entrez-le dans Réglages › Comptes (sans lui, la projection suppose une dette qui ne baisse pas).` })
  const termes = ds.filter((d) => d.role !== 'ignorer' && d.finTerme).map((d) => ({ compteId: d.compteId, nom: d.nom, mois: d.finTerme!.slice(0, 7) })).sort((x, y) => x.mois.localeCompare(y.mois))
  const termeDuplex = termes.find((x) => ds.find((d) => d.compteId === x.compteId)?.role === 'duplex')
  const variable = (r: RoleDette) => ds.some((d) => d.role === r && d.typeTaux === 'variable')
  // Avoirs : régimes enregistrés de chacun, placements libres, REEE, immobilier.
  const comptes = t.select().from(s.compte).where(eq(s.compte.actif, true)).all()
  const soldeDe = (id: string) => t.select().from(s.solde).where(eq(s.solde.compteId, id)).orderBy(desc(s.solde.date)).limit(1).get()?.soldeCents ?? 0
  let regH = 0
  let regD = 0
  let criH = 0
  let criD = 0
  let titres = 0
  let soldeReee = 0
  for (const c of comptes) {
    const v = soldeDe(c.id)
    if (v <= 0) continue
    if (['reer', 'cri', 'rente'].includes(c.type)) {
      if (c.titulaire === h.h.membre) regH += dollars(v)
      else regD += dollars(v)
      // La part immobilisée suit les règles du FRV (lib/simulateur/frv.ts).
      if (c.type === 'cri') {
        if (c.titulaire === h.h.membre) criH += dollars(v)
        else criD += dollars(v)
      }
    } else if (['celi', 'courtage'].includes(c.type)) titres += dollars(v)
    else if (c.type === 'reee') soldeReee += dollars(v)
  }
  const evaluation = (bien: string) => t.select().from(s.evaluation).where(eq(s.evaluation.bienId, bien)).orderBy(desc(s.evaluation.date)).limit(1).get()?.valeurCents ?? 0
  const duplex = dollars(evaluation('duplex'))
  if (!duplex) manques.push({ champ: 'duplex', texte: 'La valeur du duplex manque (Réglages › Comptes › Biens).' })
  if (!h.d.naissance && !h.rentes.d65) manques.push({ champ: 'naissance-d', texte: `La date de naissance de ${h.d.nom} manque : elle fixe l’année de ses 65 ans.` })
  if (!h.h.naissance) manques.push({ champ: 'naissance', texte: `La date de naissance de ${h.h.nom} manque : elle fixe l’année de ses 65 ans.` })
  if (!h.rentes.bn65 && !h.rentes.rrqH) manques.push({ champ: 'rentes', texte: 'Les rentes de retraite ne sont pas entrées : la retraite serait sans rente.' })
  const prets = ds.filter((d) => d.role === 'pret').map((d) => ({ id: d.compteId, nom: d.nom, solde: dollars(d.solde), paiement: dollars(d.paiement), taux: d.taux ?? 0 }))
  // Règles revues, avec les valeurs de la famille (hypothèses) et les facteurs publics (Paramètres annuels).
  const pa = (cle: string) => parametreAnnuel(t, cle).valeur
  const rrum = indexationRrum(h.regimes)
  const regles: Regles = {
    ...REGLES_REVUE,
    indexRegimeH: h.regimes.bnIndex,
    reductionConjoint: h.regimes.bnReductionConjoint,
    indexRegimeD: rrum.taux,
    gainPart: h.fiscal.gainPart,
    gainTaux: h.fiscal.gainTaux,
    rrqMoinsMois: pa('rrq-reduction-mois'),
    rrqPlusMois: pa('rrq-bonification-mois'),
    psvPlusMois: pa('psv-bonification-mois'),
    psvHausse75: pa('psv-hausse-75'),
    frvPlafondMoins55: pa('frv-plafond-moins-55'),
  }
  const naissanceH = h.h.naissance || `${a0 - 50}-01`
  const plusJeune = Math.max(Number(naissanceH.slice(0, 4)), h.d.naissance ? Number(h.d.naissance.slice(0, 4)) : 0)
  const anFin = h.anFin || 2055
  const base: Base = {
    debut,
    anFin,
    h: { nom: h.h.nom, naissance: naissanceH, serviceA65: h.h.serviceA65 || 25 },
    d: { nom: h.d.nom, ...(h.d.naissance ? { naissance: h.d.naissance } : {}) },
    regles,
    revenus,
    moisBoni: h.moisBoni,
    allocFinT: h.allocFin ? tDe(h.allocFin) : 10_000,
    depenses,
    reee,
    reeeFinAn: h.reeeFinAn || a0,
    rsu: Object.fromEntries(h.rsu.filter((r) => r.mois && r.net > 0).map((r) => [tDe(r.mois), r.net])),
    dettes: {
      teu: dollars(somme('duplex', (d) => d.solde)),
      teuP: dollars(somme('duplex', (d) => d.paiement)),
      teuTaux: pondere('duplex'),
      marge: dollars(somme('marge', (d) => d.solde)),
      chalet: dollars(somme('chalet', (d) => d.solde)),
      chaletP: dollars(somme('chalet', (d) => d.paiement)),
      chaletTaux: pondere('chalet'),
      chaletRenouvellementT: chalet?.finTerme ? tDe(chalet.finTerme.slice(0, 7)) : 10_000,
      courtage: dollars(somme('courtage', (d) => d.solde)),
      courtageTaux: pondere('courtage') || h.courtageTaux,
      prets,
      teuVariable: variable('duplex'),
      chaletVariable: variable('chalet'),
      ...(termeDuplex ? { teuRenouvellementT: tDe(termeDuplex.mois) } : {}),
      termes,
    },
    avoirs: { regH, regD, titres, duplex, reee: soldeReee, courants: 0, criH, criD },
    hec: { pre: h.rentes.hecPre.length ? h.rentes.hecPre : [[a0, 0]], post: h.rentes.hecPost.length ? h.rentes.hecPost : [[a0, 0]] },
    psvSeuil: (() => {
      const p = parametreAnnuel(t, 'psv-seuil')
      return { montant: p.valeur, an: p.an }
    })(),
    etudes,
    sceeTaux: pa('scee-taux'),
    horizon: Math.max(anFin, plusJeune + (h.horizon.finAge || 95)),
    ageJuge: h.horizon.esperanceVie || 90,
  }
  // Frais du chalet retirés à la vente : ceux qui sortent vraiment de vos comptes, sans les frais Airbnb reconstitués
  // (retenus à la source par la plateforme).
  const chaletCr = compteDeResultat(t, 'chalet', aujourdhui)
  const chaletFrais = chaletCr ? Math.round(dollars(chaletCr.depenses.filter((x) => x.cle !== 'interets' && x.cle !== 'airbnb-frais').reduce((a, x) => a + x.cents, 0))) : 0
  const coutFiscal = t.select().from(s.bien).where(eq(s.bien.id, 'chalet')).get()?.coutFiscal
  const chaletPrix = dollars(evaluation('chalet'))
  // Valeur nette de départ égale à l'écran Valeur nette : le reste (comptes chèques, cartes, autres soldes) entre tel quel.
  const vn = valeurAu(t, finDuMois(p.fin))
  const dettesMoteur = base.dettes.teu + base.dettes.marge + base.dettes.chalet + base.dettes.courtage + prets.reduce((a, x) => a + x.solde, 0)
  base.avoirs.courants = Math.round((dollars(vn.nette) - (regH + regD + titres + soldeReee + duplex + chaletPrix - dettesMoteur)) * 100) / 100
  // Ce qui a été mesuré, pour le pont des mesures au budget.
  const duFlux = ops.filter((o) => ['cheques', 'carte', 'marge'].includes(o.typeCompte))
  const sortie = (f: (o: (typeof ops)[number]) => boolean) => -duFlux.filter(f).reduce((a, o) => a + o.montantCents, 0)
  const mesure: Mesure = {
    debut: p.debut,
    fin: p.fin,
    flux: dollars(fluxDe(ops)),
    paies: dollars(m.paies),
    boni: dollars(m.boni),
    exceptionnels: dollars(m.exceptionnels),
    autresRevenus: dollars(m.autresRevenus),
    depenses: totalDep,
    dettes: dollars(sortie((o) => o.nature === 'capital' || (o.nature === 'interets' && o.typeCompte !== 'marge'))),
    interetsMarge: dollars(sortie((o) => o.nature === 'interets' && o.typeCompte === 'marge')),
    epargne: dollars(sortie((o) => o.nature === 'epargne')),
    autres: 0,
    etudes: etudesMesurees,
    margeCompteId: ds.find((d) => d.role === 'marge')?.compteId ?? null,
  }
  mesure.autres = Math.round((mesure.flux - (mesure.paies + mesure.boni + mesure.exceptionnels + mesure.autresRevenus - mesure.depenses - mesure.dettes - mesure.interetsMarge - mesure.epargne)) * 100) / 100
  const params: Params = {
    cibles: Object.fromEntries(depenses.map((d) => [d.id, d.cible])),
    reeeStop: false,
    autresEco: 0,
    boni: 100,
    chaletVendu: false,
    venteAn: a0 + 1,
    chaletPrix,
    venteFrais: 5,
    chaletCout: h.chaletCout ?? (coutFiscal ? dollars(coutFiscal) : chaletPrix),
    chaletFrais,
    chaletRev: revenus.chalet,
    venteDest: 'dettes',
    croiss: 2,
    infl: 2.1,
    loyerH: 3.5,
    immo: 3,
    rend: 5,
    tauxTeu: base.dettes.teuTaux,
    tauxMarge: pondere('marge'),
    tauxChalet: base.dettes.chaletTaux,
    fusion: false,
    fusAm: 20,
    bncdVente: false,
    surplus: 'dettes',
    hAge: h.h.retraiteAge || 65,
    hRed: h.rentes.hRed,
    hRrqAge: 65,
    dDep: h.rentes.dDep || a0 + 10,
    d65: h.rentes.d65 || h.rentes.dDep || a0 + 10,
    dRrqAge: 65,
    bn65: h.rentes.bn65,
    autreH: h.rentes.autreH ?? 0,
    cotRegH: h.rentes.cotRegH ?? 0,
    hecOv: 0,
    rrqH: h.rentes.rrqH,
    psvH: h.rentes.psvH,
    dRrq: h.rentes.dRrq,
    dPsv: h.rentes.dPsv,
    hPsvAge: 65,
    dPsvAge: 65,
    varEcart: 0,
    renDuree: 5,
    renType: 'fixe',
    tauxApres: Math.round((base.dettes.teuTaux + 0.5) * 100) / 100,
    pretsParMarge: [],
    achatAn: h.achat?.an ?? 0,
    achatMontant: h.achat?.montant ?? 0,
    impot: h.fiscal.impotRetraite,
    retDep: 80,
    frv: 4,
    reeeEtudes: false,
    pont: 0,
    retDepActif: 80,
    ageActifFin: 70,
    impotMode: 'fixe',
  }
  return { base, params, manques, sources, dettes: ds, hypotheses: h, mesure }
}

/** Les montants en vigueur, tels que le simulateur les lit : une seule table pour tous les écrans. */
export function montantsEnVigueur(b: BaseConstruite) {
  return {
    paiements: b.dettes.filter((d) => d.role !== 'ignorer' && d.paiement > 0).map((d) => ({ nom: d.nom, parMois: d.paiement, source: d.paiementVu ? 'vu sur vos relevés' : 'Réglages › Comptes' })),
    revenus: (Object.keys(b.base.revenus) as (keyof Base['revenus'])[]).filter((k) => b.base.revenus[k] > 0).map((k) => ({ role: k, annuel: b.base.revenus[k], source: 'relevés, 12 mois' })),
  }
}


