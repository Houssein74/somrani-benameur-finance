// Lire les hypothèses du simulateur : d'un formulaire, d'un fichier JSON ou d'un lien. Tout est vérifié avant d'écrire.
import { eq } from 'drizzle-orm'
import type { BD } from '../db'
import * as s from '../db/schema'
import { creer, modifier, type Qui } from '../journal'
import { HYPOTHESES_VIDES, ROLES, ROLES_DETTE, type Hypotheses, type Role, type RoleDette } from './base'
import type { Courbe } from './moteur'

const MOIS = /^\d{4}-(0[1-9]|1[0-2])$/
const nombre = (v: unknown, min = 0, max = 10_000_000): number | null => {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/[\s  $]/g, '').replace(',', '.'))
  return String(v ?? '').trim() === '' || !Number.isFinite(n) || n < min || n > max ? null : n
}

/** « 2029:40600; 2034:59250 » → [[2029, 40600], [2034, 59250]] ; null si illisible. */
export function lireCourbe(v: string): Courbe | null {
  const t = v.trim()
  if (!t) return []
  const pts: Courbe = []
  for (const x of t.split(/[;\n]/).map((y) => y.trim()).filter(Boolean)) {
    const [a, m] = x.split(':')
    const an = nombre(a, 1990, 2100)
    const montant = nombre(m)
    if (an == null || montant == null) return null
    pts.push([an, montant])
  }
  return pts.sort((a, b) => a[0] - b[0])
}
export const ecrireCourbe = (c: Courbe) => c.map(([a, m]) => `${a}:${m}`).join('; ')

/** « 2026-12:12000; 2028-12:3400 » → unités d'actions versées. */
export function lireRsu(v: string): Hypotheses['rsu'] | null {
  const t = v.trim()
  if (!t) return []
  const r: Hypotheses['rsu'] = []
  for (const x of t.split(/[;\n]/).map((y) => y.trim()).filter(Boolean)) {
    const [mois, m] = x.split(':').map((y) => y.trim())
    const net = nombre(m)
    if (!MOIS.test(mois ?? '') || net == null) return null
    r.push({ mois, net })
  }
  return r
}
/** « Prénom:2027:4; Prénom:2029:3:7000 » → études (prénom, première année, nombre d'années, coût par an facultatif). */
export function lireEtudes(v: string): Hypotheses['etudes'] | null {
  const t = v.trim()
  if (!t) return []
  const r: Hypotheses['etudes'] = []
  for (const x of t.split(/[;\n]/).map((y) => y.trim()).filter(Boolean)) {
    const [nom, d, a, c] = x.split(':').map((y) => y.trim())
    const debut = nombre(d, 2000, 2100)
    const annees = nombre(a, 1, 10)
    const coutAn = c ? nombre(c, 0, 200_000) : undefined
    if (!nom || nom.length > 40 || debut == null || annees == null || coutAn === null) return null
    r.push(coutAn != null ? { nom, debut, annees, coutAn } : { nom, debut, annees })
  }
  return r
}
export const ecrireEtudes = (e: Hypotheses['etudes']) => e.map((x) => `${x.nom}:${x.debut}:${x.annees}${x.coutAn != null ? `:${x.coutAn}` : ''}`).join('; ')

/**
 * Les hypothèses de la projection sorties du code (revue A10), chacune avec son libellé, sa valeur par défaut et sa
 * source. Les écrans (« Ce que la projection suppose », mise en route) les lisent d'ici.
 */
export const LIBELLES_HYPOTHESES = {
  'regimes.bnIndex': { libelle: 'Indexation de la rente du régime de la Banque, une fois versée', unite: '% par an', defaut: 0, source: 'Brochure du régime de la Banque : aucune indexation pendant la retraite.' },
  'regimes.bnReductionConjoint': { libelle: 'Réduction de la rente de la Banque pour la rente au conjoint (forme réversible à 60 %)', unite: '%', defaut: 0, source: 'Brochure du régime : réduction non chiffrée ; à lire sur le relevé (limite connue).' },
  'rentes.hRed': { libelle: 'Réduction de la rente de la Banque par année avant 65 ans (comptée au mois)', unite: '% par an', defaut: 4, source: 'Brochure du régime de la Banque : 4 % par année, soit 1/3 % par mois complet, dès 55 ans.' },
  'regimes.rrumAvant2025': { libelle: 'Indexation du RRUM, service d’avant 2025', unite: '% par an', defaut: 2, source: 'Houssein, 6 déc. 2026 (taux 2026), à confirmer sur le relevé de Doussa.' },
  'regimes.rrumDepuis2025': { libelle: 'Indexation du RRUM, service depuis 2025', unite: '% par an', defaut: 1.5, source: 'Houssein, 6 déc. 2026 (taux 2026), à confirmer sur le relevé de Doussa.' },
  'regimes.rrumPartAvant2025': { libelle: 'Part du service de Doussa d’avant 2025', unite: '%', defaut: null, source: 'Relevé du RRUM. Inconnue : un taux unique de 1,75 % est retenu, à confirmer.' },
  'fiscal.gainPart': { libelle: 'Part imposable du gain en capital (vente du chalet)', unite: '%', defaut: 50, source: 'Loi de l’impôt, 2026.' },
  'fiscal.gainTaux': { libelle: 'Taux marginal sur le gain en capital', unite: '%', defaut: 53.31, source: 'Taux marginal maximal combiné du Québec, 2026.' },
  'fiscal.impotRetraite': { libelle: 'Impôt moyen sur les revenus de retraite', unite: '%', defaut: 28, source: 'Estimation simple, un taux pour tout ; à valider avec un planificateur.' },
  'horizon.finAge': { libelle: 'Fin de la projection des conseils (âge du plus jeune)', unite: 'ans', defaut: 95, source: 'Choix de prudence : une décision de report se juge sur toute la vie.' },
  'horizon.esperanceVie': { libelle: 'Âge auquel les conseils comparent les options', unite: 'ans', defaut: 90, source: 'Espérance de vie retenue ; à changer selon votre santé et votre famille.' },
} as const

export const ecrireRsu = (r: Hypotheses['rsu']) => r.map((x) => `${x.mois}:${x.net}`).join('; ')

/** Vérifie un objet d'hypothèses (venu d'un fichier ou d'un lien) et le complète des valeurs vides ; lève une erreur lisible. */
export function verifierHypotheses(v: unknown): Hypotheses {
  if (!v || typeof v !== 'object') throw new Error('Fichier d’hypothèses illisible.')
  const { dettes: _dettes, ...x } = v as Partial<Hypotheses> & { dettes?: unknown }
  void _dettes
  const h: Hypotheses = {
    ...HYPOTHESES_VIDES,
    ...x,
    h: { ...HYPOTHESES_VIDES.h, ...x.h },
    d: { ...HYPOTHESES_VIDES.d, ...x.d },
    rentes: { ...HYPOTHESES_VIDES.rentes, ...x.rentes },
    roles: { ...x.roles },
    rolesDettes: { ...x.rolesDettes },
    rolesParMotif: [...(x.rolesParMotif ?? [])],
    rsu: [...(x.rsu ?? [])],
    etudes: [...(x.etudes ?? [])],
    regimes: { ...HYPOTHESES_VIDES.regimes, ...x.regimes },
    fiscal: { ...HYPOTHESES_VIDES.fiscal, ...x.fiscal },
    horizon: { ...HYPOTHESES_VIDES.horizon, ...x.horizon },
  }
  if (h.h.naissance && !MOIS.test(h.h.naissance)) throw new Error('Naissance : au format AAAA-MM.')
  if (h.d.naissance && !MOIS.test(h.d.naissance)) throw new Error('Naissance : au format AAAA-MM.')
  if (h.d.naissance) h.rentes.d65 = Number(h.d.naissance.slice(0, 4)) + 65
  if (h.allocFin && !MOIS.test(h.allocFin)) throw new Error('Fin des allocations : au format AAAA-MM.')
  for (const r of Object.values(h.roles)) if (!(r in ROLES)) throw new Error(`Rôle inconnu : ${r}`)
  for (const r of Object.values(h.rolesDettes)) if (!(r in ROLES_DETTE)) throw new Error(`Rôle de dette inconnu : ${r}`)
  for (const m of h.rolesParMotif) if (!m.motif || !(m.role in ROLES)) throw new Error('Un motif de revenu est illisible.')
  for (const e of h.etudes) if (!e.nom || !Number.isFinite(e.debut) || !Number.isFinite(e.annees) || e.annees < 1 || (e.coutAn != null && !(e.coutAn >= 0))) throw new Error('Une ligne d’études est illisible.')
  for (const r of h.rsu) if (!MOIS.test(r.mois) || !(r.net >= 0)) throw new Error('Une ligne d’unités d’actions est illisible.')
  for (const c of [h.rentes.hecPre, h.rentes.hecPost]) if (!Array.isArray(c) || c.some((p) => !Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite))) throw new Error('Une courbe de rente est illisible.')
  const nums: [string, number][] = [
    ['serviceA65', h.h.serviceA65], ['moisBoni', h.moisBoni], ['reeeFinAn', h.reeeFinAn], ['anFin', h.anFin], ['courtageTaux', h.courtageTaux],
    ...(Object.entries(h.rentes).filter(([, y]) => typeof y === 'number') as [string, number][]),
    ...(Object.entries({ ...h.regimes, ...h.fiscal, ...h.horizon }).filter(([, y]) => y !== null) as [string, number][]),
  ]
  for (const [k, n] of nums) if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) throw new Error(`Valeur illisible : ${k}`)
  if (h.moisBoni < 1 || h.moisBoni > 12) throw new Error('Mois du boni : de 1 à 12.')
  if (h.regimes.rrumPartAvant2025 != null && h.regimes.rrumPartAvant2025 > 100) throw new Error('Part du service d’avant 2025 : de 0 à 100 %.')
  for (const [k, v] of [['bnReductionConjoint', h.regimes.bnReductionConjoint], ['gainPart', h.fiscal.gainPart], ['gainTaux', h.fiscal.gainTaux], ['impotRetraite', h.fiscal.impotRetraite]] as const) if (v > 100) throw new Error(`Valeur illisible : ${k}`)
  if (h.horizon.finAge < 70 || h.horizon.finAge > 110 || h.horizon.esperanceVie < 65 || h.horizon.esperanceVie > 110) throw new Error('Âges de la projection : de 65 à 110 ans.')
  return h
}

/** Les hypothèses d'un formulaire de l'écran Hypothèses. */
export function hypothesesDuFormulaire(f: FormData, avant: Hypotheses): Hypotheses {
  const g = (k: string) => String(f.get(k) ?? '').trim()
  const n = (k: string, defaut: number, min = 0, max = 10_000_000) => {
    const v = nombre(g(k), min, max)
    if (g(k) !== '' && v == null) throw new Error(`Valeur illisible : ${k}`)
    return v ?? defaut
  }
  const pre = lireCourbe(g('hecPre'))
  const post = lireCourbe(g('hecPost'))
  const rsu = lireRsu(g('rsu'))
  const etudes = lireEtudes(g('etudes'))
  if (!etudes) throw new Error('Études : écrivez « Prénom:première année:nombre d’années; … ».')
  if (!pre || !post) throw new Error('Rentes de la personne 2 : écrivez « année:montant; année:montant ».')
  if (!rsu) throw new Error('Unités d’actions : écrivez « AAAA-MM:montant; … ».')
  const roles: Record<string, Role> = { ...avant.roles }
  const rolesDettes: Record<string, RoleDette> = { ...avant.rolesDettes }
  for (const [k, v] of f.entries()) {
    if (k.startsWith('role:') && typeof v === 'string' && v in ROLES) roles[k.slice(5)] = v as Role
    if (k.startsWith('roleDette:') && typeof v === 'string' && v in ROLES_DETTE) rolesDettes[k.slice(10)] = v as RoleDette
  }
  return verifierHypotheses({
    ...avant,
    h: { ...avant.h, nom: g('hNom') || avant.h.nom, naissance: g('hNaissance'), serviceA65: n('serviceA65', avant.h.serviceA65, 1, 50) },
    d: { ...avant.d, nom: g('dNom') || avant.d.nom, naissance: g('dNaissance') },
    roles,
    rolesDettes,
    moisBoni: n('moisBoni', avant.moisBoni, 1, 12),
    allocFin: g('allocFin'),
    reeeFinAn: n('reeeFinAn', avant.reeeFinAn, 0, 2100),
    rsu,
    etudes,
    rentes: {
      bn65: n('bn65', 0),
      hRed: n('hRed', 0, 0, 20),
      rrqH: n('rrqH', 0),
      psvH: n('psvH', 0),
      dRrq: n('dRrq', 0),
      dPsv: n('dPsv', 0),
      dDep: n('dDep', 0, 0, 2100),
      d65: MOIS.test(g('dNaissance')) ? Number(g('dNaissance').slice(0, 4)) + 65 : g('d65') ? n('d65', 0, 0, 2100) : avant.rentes.d65,
      hecPre: pre,
      hecPost: post,
    },
    chaletCout: g('chaletCout') ? n('chaletCout', 0) : null,
    courtageTaux: n('courtageTaux', 0, 0, 30),
    anFin: n('anFin', 2055, 2030, 2100),
  })
}

/**
 * Les conditions d'une dette que le lien peut aussi poser (Réglages › Comptes) : taux, paiement en dollars, fin du terme.
 * `compte` est un bout du nom du compte (sans accents ni casse) ; `type` le restreint. Plusieurs comptes peuvent répondre
 * (les deux hypothèques d'un même bien) : chacun reçoit ces conditions.
 */
export type ConditionsDette = { compte: string; type?: 'hypotheque' | 'pret' | 'marge'; taux?: number; typeTaux?: 'fixe' | 'variable'; paiement?: number; frequence?: 'mensuel' | 'aux_deux_semaines' | 'hebdomadaire'; finTerme?: string }
const JOUR = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/
const simple = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

export function verifierDettes(v: unknown): ConditionsDette[] {
  if (v == null) return []
  if (!Array.isArray(v)) throw new Error('Conditions des dettes illisibles.')
  return v.map((x: ConditionsDette) => {
    if (!x || typeof x.compte !== 'string') throw new Error('Une condition de dette n’a pas de compte.')
    if (x.type && !['hypotheque', 'pret', 'marge'].includes(x.type)) throw new Error(`Type de dette inconnu : ${x.type}`)
    if (x.taux != null && !(x.taux >= 0 && x.taux < 30)) throw new Error('Un taux est illisible.')
    if (x.paiement != null && !(x.paiement > 0 && x.paiement < 100_000)) throw new Error('Un paiement est illisible.')
    if (x.finTerme != null && !JOUR.test(x.finTerme)) throw new Error('Une fin de terme est illisible (AAAA-MM-JJ).')
    if (x.typeTaux && !['fixe', 'variable'].includes(x.typeTaux)) throw new Error('Type de taux : fixe ou variable.')
    if (x.frequence && !['mensuel', 'aux_deux_semaines', 'hebdomadaire'].includes(x.frequence)) throw new Error('Fréquence de paiement inconnue.')
    return x
  })
}

/** Les comptes que chaque condition vise, pour l'aperçu et l'enregistrement. */
export function comptesVises(t: BD, dettes: ConditionsDette[]) {
  const comptes = t.select().from(s.compte).where(eq(s.compte.actif, true)).all().filter((c) => ['hypotheque', 'pret', 'marge'].includes(c.type))
  return dettes.map((d) => ({ d, comptes: comptes.filter((c) => (!d.type || c.type === d.type) && simple(c.nom).includes(simple(d.compte))) }))
}

/** Pose les conditions sur chaque compte visé, au journal ; rend les noms des comptes touchés. */
export function appliquerDettes(t: BD, dettes: ConditionsDette[], qui: Qui): string[] {
  const touches: string[] = []
  for (const { d, comptes } of comptesVises(t, dettes))
    for (const c of comptes) {
      const ch: Record<string, unknown> = {}
      if (d.taux != null) ch.taux = d.taux
      if (d.typeTaux) ch.typeTaux = d.typeTaux
      if (d.paiement != null) {
        ch.paiementCents = Math.round(d.paiement * 100)
        ch.frequence = d.frequence ?? 'mensuel'
      }
      if (d.finTerme) ch.finTerme = d.finTerme
      if (!Object.keys(ch).length) continue
      const existe = t.select().from(s.dette).where(eq(s.dette.compteId, c.id)).get()
      if (existe && Object.entries(ch).every(([k, v]) => (existe as Record<string, unknown>)[k] === v)) continue
      if (existe) modifier(t, 'dette', c.id, ch, qui, `Conditions de la dette reprises d’un lien : ${c.nom}`)
      else creer(t, 'dette', { compteId: c.id, ...ch }, qui, `Conditions de la dette reprises d’un lien : ${c.nom}`)
      touches.push(c.nom)
    }
  return touches
}

/** Un lien d'import : le JSON des hypothèses en base64url, avec au besoin les conditions des dettes. */
export function lireLien(v: string): { hypotheses: Hypotheses; dettes: ConditionsDette[] } | null {
  try {
    const brut = JSON.parse(Buffer.from(v, 'base64url').toString('utf8'))
    return { hypotheses: verifierHypotheses(brut), dettes: verifierDettes(brut?.dettes) }
  } catch {
    return null
  }
}
export function lireLienHypotheses(v: string): Hypotheses | null {
  return lireLien(v)?.hypotheses ?? null
}
