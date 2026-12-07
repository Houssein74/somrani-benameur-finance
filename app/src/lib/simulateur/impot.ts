// Impôt sur le revenu d'une personne au Québec, par tranches (fédéral + Québec), en dollars de 2026.
// Une estimation pour comparer des stratégies de retraits, pas une déclaration : seuls les montants personnels de base
// sont comptés (ni montant pour âge, ni crédit pour revenu de pension, ni récupération de ces crédits) : elle est donc
// un peu plus haute que l'impôt réel.
// Sources : ARC, « Taux d'impôt fédéral pour 2026 » (canada.ca) ; tables 2026 du Québec (KPMG, janv. 2026) ; montant
// personnel de base fédéral 16 452 $ (BDO, Renseignements fiscaux 2026) et du Québec 18 952 $ (mise à jour
// économique du Québec, nov. 2025). Vérifiées le 6 déc. 2026.

type Tranches = [number, number][] // [seuil, taux %] : le taux s'applique au revenu au-delà du seuil

export const IMPOT_AN = 2026
const FEDERAL: Tranches = [[0, 14], [58523, 20.5], [117045, 26], [181440, 29], [258482, 33]]
const QUEBEC: Tranches = [[0, 14], [54345, 19], [108680, 24], [132245, 25.75]]
const BASE_FEDERAL = 16452
const BASE_QUEBEC = 18952
/** Abattement du Québec : l'impôt fédéral d'un résident du Québec est réduit de 16,5 %. */
const ABATTEMENT = 16.5

const parTranches = (r: number, t: Tranches) => {
  let impot = 0
  for (let i = 0; i < t.length; i++) {
    const [seuil, taux] = t[i]
    const haut = i + 1 < t.length ? t[i + 1][0] : Infinity
    if (r > seuil) impot += ((Math.min(r, haut) - seuil) * taux) / 100
  }
  return impot
}

/** L'impôt d'une personne sur un revenu imposable annuel, en dollars de 2026 (fédéral après abattement + Québec). */
export function impotAnnuel(revenu: number): number {
  if (!(revenu > 0)) return 0
  const federal = Math.max(0, parTranches(revenu, FEDERAL) - (BASE_FEDERAL * FEDERAL[0][1]) / 100) * (1 - ABATTEMENT / 100)
  const quebec = Math.max(0, parTranches(revenu, QUEBEC) - (BASE_QUEBEC * QUEBEC[0][1]) / 100)
  return federal + quebec
}

/** Le taux marginal combiné (%) à un revenu donné, en dollars de 2026. */
export function tauxMarginal(revenu: number): number {
  return (impotAnnuel(revenu + 100) - impotAnnuel(revenu)) // sur 100 $
}
