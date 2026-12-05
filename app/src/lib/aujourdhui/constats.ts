// Constats d'Insights : des chiffres à connaître, sans alerte ni score. « Dépenses courantes » répond à la demande
// du 28 nov. (les dépenses sans les voyages ni les gros achats ponctuels, comme les bijoux) ; « Outils d'IA » à celle
// sur les logiciels (usage personnel, jamais présentés comme déductibles).
import type { BD } from '../db'
import { abonnements } from '../abonnements'
import { operationsEntre } from '../analyses'
import { periode, finDuMois } from '../ensemble'
import { estDepense } from '../ledger/definitions'
import { FAMILLES_SERVICES } from './detecteurs'

/** Catégories où un gros achat isolé est « ponctuel » (pas l'épicerie, les taxes ou les assurances). */
const PONCTUELLES = new Set(['magasinage', 'loisirs', 'famille', 'sante', 'restos', 'comptant', 'auto', 'maison'])
export const SEUIL_PONCTUEL = 100_000 // 1 000 $

export type DepensesCourantes = {
  periode: { debut: string; fin: string }
  total: number
  voyages: number
  ponctuels: { nom: string; date: string; cents: number; categorie: string | null }[]
  courantes: number
  parMois: number
}

export function depensesCourantes(bd: BD, aujourdhui?: string): DepensesCourantes | null {
  const p = periode(bd, aujourdhui)
  if (!p) return null
  const ops = operationsEntre(bd, `${p.debut}-01`, finDuMois(p.fin)).filter((o) => estDepense(o.nature) && o.nature !== 'interets')
  const total = -ops.reduce((t, o) => t + o.montantCents, 0)
  const voyages = -ops.filter((o) => o.categorieId === 'voyages').reduce((t, o) => t + o.montantCents, 0)
  const parMarchand = new Map<string, number>()
  for (const o of ops) if (o.marchandId) parMarchand.set(o.marchandId, (parMarchand.get(o.marchandId) ?? 0) + 1)
  const ponctuels = ops
    .filter((o) => o.categorieId && PONCTUELLES.has(o.categorieId) && -o.montantCents >= SEUIL_PONCTUEL && (!o.marchandId || (parMarchand.get(o.marchandId) ?? 0) <= 2))
    .map((o) => ({ nom: o.marchandNom ?? o.description, date: o.dateOperation, cents: -o.montantCents, categorie: o.categorieNom }))
    .sort((a, b) => b.cents - a.cents)
  const courantes = total - voyages - ponctuels.reduce((t, x) => t + x.cents, 0)
  return { periode: { debut: p.debut, fin: p.fin }, total, voyages, ponctuels, courantes, parMois: Math.round(courantes / 12) }
}

export function outilsIa(bd: BD) {
  const ia = FAMILLES_SERVICES.find((f) => f.ia)!
  const liste = abonnements(bd).filter((a) => a.statut === 'actif' && !a.arrete && ia.motif.test(a.nom))
  return { liste, parAn: liste.reduce((t, a) => t + a.parMoisCents * 12, 0) }
}
