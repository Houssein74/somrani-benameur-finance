// Constats d'Insights : des chiffres à connaître, sans alerte ni score. « Dépenses courantes » répond à la demande
// du 28 nov. (les dépenses sans les voyages ni les gros achats ponctuels, comme les bijoux) ; « Outils d'IA » à celle
// sur les logiciels (usage personnel, jamais présentés comme déductibles).
import type { BD } from '../db'
import { abonnements } from '../abonnements'
import { operationsEntre } from '../analyses'
import { periode, finDuMois, totalDepenses } from '../ensemble'
import { FAMILLES_SERVICES } from './detecteurs'

/** Catégories où un gros achat isolé est « ponctuel » (pas l'épicerie, les taxes ou les assurances). */
const PONCTUELLES = new Set(['magasinage', 'loisirs', 'famille', 'sante', 'restos', 'comptant', 'auto', 'maison'])
export const SEUIL_PONCTUEL = 100_000 // 1 000 $

export type DepensesCourantes = {
  periode: { debut: string; fin: string }
  /** Toutes les dépenses de la période, le même chiffre que Vue d'ensemble (intérêts inclus, remboursements déduits). */
  total: number
  interets: number
  voyages: number
  ponctuels: { nom: string; date: string; cents: number; categorie: string | null }[]
  courantes: number
  /** Mois mesurés (au moins un relevé) : la moyenne divise par eux, pas par 12. */
  moisMesures: number
  parMois: number
}

/**
 * Le total des dépenses d'une période, net des remboursements et intérêts inclus : celui de Vue d'ensemble.
 * Calcul local isolé en attendant `totalDepenses(t, periode)` de lib/ensemble.ts (C2 de la revue), qui le remplace.
 */
/** Le total des dépenses d'Insights : le même calcul que Vue d'ensemble (lib/ensemble.ts, totalDepenses). */
export function totalDepensesPeriode(bd: BD, p: { debut: string; fin: string }): number {
  return totalDepenses(bd, p)
}

export function depensesCourantes(bd: BD, aujourdhui?: string): DepensesCourantes | null {
  const p = periode(bd, aujourdhui)
  if (!p) return null
  const ops = operationsEntre(bd, `${p.debut}-01`, finDuMois(p.fin))
  const total = totalDepensesPeriode(bd, p)
  const interets = -ops.filter((o) => o.nature === 'interets').reduce((t, o) => t + o.montantCents, 0)
  // Les voyages nets de leurs remboursements (un vol remboursé ne compte pas).
  const voyages = -ops.filter((o) => o.categorieId === 'voyages' && (o.nature === 'depense' || o.nature === 'remboursement')).reduce((t, o) => t + o.montantCents, 0)
  const achats = ops.filter((o) => o.nature === 'depense')
  const parMarchand = new Map<string, number>()
  for (const o of achats) if (o.marchandId) parMarchand.set(o.marchandId, (parMarchand.get(o.marchandId) ?? 0) + 1)
  const ponctuels = achats
    .filter((o) => o.categorieId && PONCTUELLES.has(o.categorieId) && -o.montantCents >= SEUIL_PONCTUEL && (!o.marchandId || (parMarchand.get(o.marchandId) ?? 0) <= 2))
    .map((o) => ({ nom: o.marchandNom ?? o.description, date: o.dateOperation, cents: -o.montantCents, categorie: o.categorieNom }))
    .sort((a, b) => b.cents - a.cents)
  const courantes = total - interets - voyages - ponctuels.reduce((t, x) => t + x.cents, 0)
  const moisMesures = Math.max(1, p.moisMesures)
  return { periode: { debut: p.debut, fin: p.fin }, total, interets, voyages, ponctuels, courantes, moisMesures, parMois: Math.round(courantes / moisMesures) }
}

export function outilsIa(bd: BD) {
  const ia = FAMILLES_SERVICES.find((f) => f.ia)!
  const liste = abonnements(bd).filter((a) => a.statut === 'actif' && !a.arrete && ia.motif.test(a.nom))
  return { liste, parAn: liste.reduce((t, a) => t + a.parMoisCents * 12, 0) }
}
