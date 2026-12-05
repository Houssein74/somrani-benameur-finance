// Lire les hypothèses du simulateur : d'un formulaire, d'un fichier JSON ou d'un lien. Tout est vérifié avant d'écrire.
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
/** « Prénom:2027:4; Prénom:2029:3 » → études (prénom, première année, nombre d'années). */
export function lireEtudes(v: string): Hypotheses['etudes'] | null {
  const t = v.trim()
  if (!t) return []
  const r: Hypotheses['etudes'] = []
  for (const x of t.split(/[;\n]/).map((y) => y.trim()).filter(Boolean)) {
    const [nom, d, a] = x.split(':').map((y) => y.trim())
    const debut = nombre(d, 2000, 2100)
    const annees = nombre(a, 1, 10)
    if (!nom || nom.length > 40 || debut == null || annees == null) return null
    r.push({ nom, debut, annees })
  }
  return r
}
export const ecrireEtudes = (e: Hypotheses['etudes']) => e.map((x) => `${x.nom}:${x.debut}:${x.annees}`).join('; ')

export const ecrireRsu = (r: Hypotheses['rsu']) => r.map((x) => `${x.mois}:${x.net}`).join('; ')

/** Vérifie un objet d'hypothèses (venu d'un fichier ou d'un lien) et le complète des valeurs vides ; lève une erreur lisible. */
export function verifierHypotheses(v: unknown): Hypotheses {
  if (!v || typeof v !== 'object') throw new Error('Fichier d’hypothèses illisible.')
  const x = v as Partial<Hypotheses>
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
  }
  if (h.h.naissance && !MOIS.test(h.h.naissance)) throw new Error('Naissance : au format AAAA-MM.')
  if (h.allocFin && !MOIS.test(h.allocFin)) throw new Error('Fin des allocations : au format AAAA-MM.')
  for (const r of Object.values(h.roles)) if (!(r in ROLES)) throw new Error(`Rôle inconnu : ${r}`)
  for (const r of Object.values(h.rolesDettes)) if (!(r in ROLES_DETTE)) throw new Error(`Rôle de dette inconnu : ${r}`)
  for (const m of h.rolesParMotif) if (!m.motif || !(m.role in ROLES)) throw new Error('Un motif de revenu est illisible.')
  for (const e of h.etudes) if (!e.nom || !Number.isFinite(e.debut) || !Number.isFinite(e.annees) || e.annees < 1) throw new Error('Une ligne d’études est illisible.')
  for (const r of h.rsu) if (!MOIS.test(r.mois) || !(r.net >= 0)) throw new Error('Une ligne d’unités d’actions est illisible.')
  for (const c of [h.rentes.hecPre, h.rentes.hecPost]) if (!Array.isArray(c) || c.some((p) => !Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite))) throw new Error('Une courbe de rente est illisible.')
  const nums: [string, number][] = [['serviceA65', h.h.serviceA65], ['moisBoni', h.moisBoni], ['reeeFinAn', h.reeeFinAn], ['anFin', h.anFin], ['courtageTaux', h.courtageTaux], ...Object.entries(h.rentes).filter(([, y]) => typeof y === 'number') as [string, number][]]
  for (const [k, n] of nums) if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) throw new Error(`Valeur illisible : ${k}`)
  if (h.moisBoni < 1 || h.moisBoni > 12) throw new Error('Mois du boni : de 1 à 12.')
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
    d: { ...avant.d, nom: g('dNom') || avant.d.nom },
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
      d65: n('d65', 0, 0, 2100),
      hecPre: pre,
      hecPost: post,
    },
    chaletCout: g('chaletCout') ? n('chaletCout', 0) : null,
    courtageTaux: n('courtageTaux', 0, 0, 30),
    anFin: n('anFin', 2055, 2030, 2100),
  })
}

/** Un lien d'import : le JSON des hypothèses en base64url. */
export function lireLienHypotheses(v: string): Hypotheses | null {
  try {
    return verifierHypotheses(JSON.parse(Buffer.from(v, 'base64url').toString('utf8')))
  } catch {
    return null
  }
}
