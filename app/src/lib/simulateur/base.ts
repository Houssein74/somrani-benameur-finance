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
import type { Base, Courbe, Params } from './moteur'
import { economiesAbonnements } from '../mesures'
import { parametreAnnuel } from '../parametres-annuels'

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
  h: { nom: string; naissance: string; serviceA65: number; membre: string }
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
  rentes: { bn65: number; hRed: number; rrqH: number; psvH: number; dRrq: number; dPsv: number; dDep: number; d65: number; hecPre: Courbe; hecPost: Courbe }
  chaletCout: number | null
  courtageTaux: number
  anFin: number
  /** Les études à venir de chaque enfant : prénom, première année (septembre), nombre d'années. */
  etudes: { nom: string; debut: number; annees: number }[]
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
  }
}

export function ecrireHypotheses(t: BD, h: Hypotheses, qui: Qui, resume = 'Hypothèses du simulateur modifiées') {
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
  exceptionnels: { date: string; cents: number }[]
  /** Le rythme actuel, par an : la médiane des 6 derniers dépôts réguliers fois le nombre de jours de dépôt en 12 mois
   *  (une paie qui a augmenté en cours d'année compte à son montant d'aujourd'hui). Null s'il y a moins de 12 dépôts. */
  rythme: number | null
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
      // Un dépôt plus d'une fois et demie au-dessus de la médiane de sa source est isolé (boni, unités d'actions).
      const med = mediane(liste.map((o) => o.montantCents))
      const exceptionnels = liste.length >= 6 ? liste.filter((o) => o.montantCents > med * 1.5).map((o) => ({ date: o.dateOperation, cents: o.montantCents })) : []
      const total = liste.reduce((x, o) => x + o.montantCents, 0)
      const exc = new Set(exceptionnels.map((e) => `${e.date}|${e.cents}`))
      const reguliers = liste.filter((o) => !exc.has(`${o.dateOperation}|${o.montantCents}`))
      const jours = new Set(liste.map((o) => o.dateOperation)).size
      const rythme = liste.length >= 12 && reguliers.length >= 6 ? Math.round(mediane(reguliers.slice(-6).map((o) => o.montantCents)) * jours) : null
      return { cle, nom: dernier.marchandNom ?? dernier.description, categorie: dernier.categorieNom, role, choisi: cle in h.roles, total, regulier: total - exceptionnels.reduce((x, e) => x + e.cents, 0), exceptionnels, rythme }
    })
    .sort((a, b) => b.total - a.total)
}

export type DetteSource = { compteId: string; nom: string; type: string; role: RoleDette; solde: number; paiement: number; paiementVu: boolean; taux: number | null; finTerme: string | null; bienId: string | null }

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
    res.push({ compteId: c.id, nom: c.nom, type: c.type, role: h.rolesDettes[c.id] ?? defaut, solde: -so.soldeCents, paiement: entre || vu, paiementVu: !entre && vu > 0, taux: d?.taux ?? null, finTerme: d?.finTerme ?? null, bienId: c.bienId })
  }
  return res.sort((a, b) => b.solde - a.solde)
}

export type Manque = { champ: string; texte: string }
export type BaseConstruite = { base: Base; params: Params; manques: Manque[]; sources: SourceRevenu[]; dettes: DetteSource[]; hypotheses: Hypotheses }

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
  for (const x of sources) {
    if (x.role === 'ignorer') continue
    if (x.role === 'bn') {
      // Les paies au rythme d'aujourd'hui ; le boni est le gros dépôt du mois du boni ; les autres gros dépôts
      // (unités d'actions) ne se répètent pas : ils viennent des hypothèses.
      revenus.bn += dollars(x.rythme ?? x.regulier)
      revenus.boni += dollars(x.exceptionnels.filter((e) => Number(e.date.slice(5, 7)) === h.moisBoni).reduce((a, e) => a + e.cents, 0))
    } else if (x.role === 'hec') revenus.hec += dollars(x.rythme ?? x.total)
    else revenus[x.role] += dollars(x.total)
  }
  if (!sources.some((x) => x.choisi) && !h.rolesParMotif.length) manques.push({ champ: 'roles', texte: `Dites à qui va chaque paie : sinon tout compte comme le salaire de ${h.h.nom}.` })
  // Dépenses de vie : 12 mois mesurés par catégorie ; la cible est votre budget, sinon ce qui a été mesuré.
  const ops = operationsEntre(t, `${p.debut}-01`, finDuMois(p.fin))
  const parCat = depensesParCategorieEtMois(ops)
  const cats = t.select().from(s.categorie).where(and(eq(s.categorie.actif, true), eq(s.categorie.nature, 'depense'))).all()
  const budgets = new Map(t.select().from(s.budget).all().map((b) => [b.categorieId, b]))
  const total = (id: string) => dollars([...(parCat.get(id)?.values() ?? [])].reduce((a, v) => a + v, 0))
  // Vos mesures : un budget fixe la cible de sa catégorie ; sans budget, les abonnements arrêtés en sont retirés.
  const arretes = economiesAbonnements(t, ops)
  const depenses = [...cats.map((c) => ({ id: c.id, nom: c.nom })), { id: 'sans-categorie', nom: 'Dépenses pas encore classées' }]
    .map(({ id, nom }) => {
      const b = budgets.get(id)
      const mesure = Math.round(total(id))
      const sansAbos = Math.max(0, mesure - Math.round(dollars(arretes.get(id) ?? 0)))
      const cible = b ? Math.round(dollars(b.periode === 'mois' ? b.montantCents * 12 : b.montantCents)) : sansAbos
      const noteAbos = !b && sansAbos < mesure ? `Sans les abonnements que vous arrêtez : ${Math.round(mesure - sansAbos).toLocaleString('fr-CA')} $ par an de moins.` : undefined
      if (id === 'sans-categorie') return { id, label: nom, base: mesure, cible, note: `12 derniers mois : ${Math.round(mesure / 1000)} k$. Des achats réels sans catégorie (pas des virements) : Claude les classe par marchand dans Déposer › Classer, et ils rejoignent leurs catégories.` }
      return { id, label: nom, base: mesure, cible, note: b ? `Votre budget : ${Math.round(dollars(b.montantCents)).toLocaleString('fr-CA')} $ ${b.periode === 'mois' ? 'par mois' : 'par an'}` : noteAbos }
    })
    .filter((d) => d.base > 0 || d.cible > 0)
  const sansCat = depenses.find((d) => d.id === 'sans-categorie')
  const totalDep = depenses.reduce((a, d) => a + d.base, 0)
  if (sansCat && sansCat.base > 0.05 * totalDep) manques.push({ champ: 'sans-categorie', texte: `${Math.round(sansCat.base / 1000)} k$ de dépenses des 12 derniers mois n’ont pas encore de catégorie : le budget les garde en un seul poste. Claude les classe par marchand (Déposer › Classer).` })
  const reee = dollars(-ops.filter((o) => o.nature === 'epargne' && o.montantCents < 0).reduce((a, o) => a + o.montantCents, 0))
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
  if (chalet && !chalet.finTerme) manques.push({ champ: 'terme-chalet', texte: 'La fin du terme de l’hypothèque du chalet manque (Réglages › Comptes).' })
  for (const d of ds.filter((x) => (x.role === 'duplex' || x.role === 'chalet' || x.role === 'pret') && !x.paiement)) manques.push({ champ: `paiement-${d.compteId}`, texte: `Le paiement de « ${d.nom} » manque et aucun paiement n’a été trouvé sur vos relevés : entrez-le dans Réglages › Comptes (sans lui, la projection suppose une dette qui ne baisse pas).` })
  // Avoirs : régimes enregistrés de chacun, placements libres, immobilier.
  const comptes = t.select().from(s.compte).where(eq(s.compte.actif, true)).all()
  const soldeDe = (id: string) => t.select().from(s.solde).where(eq(s.solde.compteId, id)).orderBy(desc(s.solde.date)).limit(1).get()?.soldeCents ?? 0
  let regH = 0
  let regD = 0
  let titres = 0
  for (const c of comptes) {
    const v = soldeDe(c.id)
    if (v <= 0) continue
    if (['reer', 'cri', 'rente'].includes(c.type)) {
      if (c.titulaire === h.h.membre) regH += dollars(v)
      else regD += dollars(v)
    } else if (['celi', 'courtage'].includes(c.type)) titres += dollars(v)
  }
  const evaluation = (bien: string) => t.select().from(s.evaluation).where(eq(s.evaluation.bienId, bien)).orderBy(desc(s.evaluation.date)).limit(1).get()?.valeurCents ?? 0
  const duplex = dollars(evaluation('duplex'))
  if (!duplex) manques.push({ champ: 'duplex', texte: 'La valeur du duplex manque (Réglages › Comptes › Biens).' })
  if (!h.d.naissance && !h.rentes.d65) manques.push({ champ: 'naissance-d', texte: `La date de naissance de ${h.d.nom} manque : elle fixe l’année de ses 65 ans.` })
  if (!h.h.naissance) manques.push({ champ: 'naissance', texte: `La date de naissance de ${h.h.nom} manque : elle fixe l’année de ses 65 ans.` })
  if (!h.rentes.bn65 && !h.rentes.rrqH) manques.push({ champ: 'rentes', texte: 'Les rentes de retraite ne sont pas entrées : la retraite serait sans rente.' })
  const prets = ds.filter((d) => d.role === 'pret').map((d) => ({ id: d.compteId, nom: d.nom, solde: dollars(d.solde), paiement: dollars(d.paiement), taux: d.taux ?? 0 }))
  const base: Base = {
    debut,
    anFin: h.anFin || 2055,
    h: { nom: h.h.nom, naissance: h.h.naissance || `${a0 - 50}-01`, serviceA65: h.h.serviceA65 || 25 },
    d: { nom: h.d.nom },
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
    },
    avoirs: { regH, regD, titres, duplex },
    hec: { pre: h.rentes.hecPre.length ? h.rentes.hecPre : [[a0, 0]], post: h.rentes.hecPost.length ? h.rentes.hecPost : [[a0, 0]] },
    psvSeuil: (() => {
      const p = parametreAnnuel(t, 'psv-seuil')
      return { montant: p.valeur, an: p.an }
    })(),
  }
  const chaletCr = compteDeResultat(t, 'chalet', aujourdhui)
  const chaletFrais = chaletCr ? Math.round(dollars(chaletCr.depenses.filter((x) => x.cle !== 'interets').reduce((a, x) => a + x.cents, 0))) : 0
  const coutFiscal = t.select().from(s.bien).where(eq(s.bien.id, 'chalet')).get()?.coutFiscal
  const params: Params = {
    cibles: Object.fromEntries(depenses.map((d) => [d.id, d.cible])),
    reeeStop: false,
    autresEco: 0,
    boni: 100,
    chaletVendu: false,
    venteAn: a0 + 1,
    chaletPrix: dollars(evaluation('chalet')),
    venteFrais: 5,
    chaletCout: h.chaletCout ?? (coutFiscal ? dollars(coutFiscal) : dollars(evaluation('chalet'))),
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
    hAge: 65,
    hRed: h.rentes.hRed,
    hRrqAge: 65,
    dDep: h.rentes.dDep || a0 + 10,
    d65: h.rentes.d65 || h.rentes.dDep || a0 + 10,
    dRrqAge: 65,
    bn65: h.rentes.bn65,
    hecOv: 0,
    rrqH: h.rentes.rrqH,
    psvH: h.rentes.psvH,
    dRrq: h.rentes.dRrq,
    dPsv: h.rentes.dPsv,
    renDuree: 5,
    renType: 'fixe',
    tauxApres: Math.round((base.dettes.teuTaux + 0.5) * 100) / 100,
    pretsParMarge: [],
    achatAn: 0,
    achatMontant: 0,
    impot: 28,
    retDep: 80,
    frv: 4,
  }
  return { base, params, manques, sources, dettes: ds, hypotheses: h }
}

/** Les montants en vigueur, tels que le simulateur les lit : une seule table pour tous les écrans. */
export function montantsEnVigueur(b: BaseConstruite) {
  return {
    paiements: b.dettes.filter((d) => d.role !== 'ignorer' && d.paiement > 0).map((d) => ({ nom: d.nom, parMois: d.paiement, source: d.paiementVu ? 'vu sur vos relevés' : 'Réglages › Comptes' })),
    revenus: (Object.keys(b.base.revenus) as (keyof Base['revenus'])[]).filter((k) => b.base.revenus[k] > 0).map((k) => ({ role: k, annuel: b.base.revenus[k], source: 'relevés, 12 mois' })),
  }
}


