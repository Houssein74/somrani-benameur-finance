// Contrôle d'un relevé lu : solde d'ouverture + opérations = solde de clôture, au cent, pour chaque compte.
import type { CompteLu, ReleveLu } from './types'

export type ControleCompte = {
  derniers4: string
  ouvertureCents: number | null
  sommeCents: number
  clotureCents: number | null
  ecartCents: number | null // null : non contrôlé (export sans solde)
  nbOperations: number
}

export function controlerCompte(c: CompteLu): ControleCompte {
  const somme = c.operations.reduce((s, o) => s + o.montantCents, 0)
  const ecart = c.soldeOuvertureCents != null && c.soldeClotureCents != null ? c.soldeOuvertureCents + somme - c.soldeClotureCents : null
  return { derniers4: c.derniers4, ouvertureCents: c.soldeOuvertureCents, sommeCents: somme, clotureCents: c.soldeClotureCents, ecartCents: ecart, nbOperations: c.operations.length }
}

export const controler = (r: ReleveLu) => r.comptes.map(controlerCompte)

/** Un relevé balance si chaque compte contrôlable a un écart nul. Un export sans solde n'est pas en défaut. */
export const balance = (cs: ControleCompte[]) => cs.every((c) => c.ecartCents == null || c.ecartCents === 0)
