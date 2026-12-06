// Règles comptables de Boussole : une seule source, utilisée par chaque écran, chaque détecteur,
// l'export Excel et le serveur MCP. Le texte affiché dans Réglages vient d'ici (DEFINITIONS).
import type { Nature } from '../db/schema'

export const VERSION_DEFINITIONS = '2026-12-04'

export const DEFINITIONS: { terme: string; texte: string }[] = [
  { terme: 'Revenu', texte: 'Argent qui entre et enrichit la famille : paies nettes déposées, loyer du duplex, Airbnb, VRBO et locations directes, YouTube, remboursements d’impôt, allocations, intérêts et dividendes reçus. Pas un revenu : un virement entre vos comptes, une avance de marge, un remboursement d’achat, la vente d’un bien.' },
  { terme: 'Dépense', texte: 'Argent consommé : achats, intérêts, frais, taxes, assurances, paiement d’une facture. Pas une dépense : le capital d’un prêt, une cotisation REEE ou REER, le paiement d’une carte, le document d’une facture lui-même.' },
  { terme: 'Transfert', texte: 'Mouvement entre deux poches de votre patrimoine : entre vos comptes, paiement de carte, avance de marge, capital remboursé (vers une dette), épargne vers un placement. Toujours apparié avec son autre moitié quand elle est visible.' },
  { terme: 'Remboursement', texte: 'Crédit d’un marchand déjà payé (retour, ajustement) : il diminue la dépense de la catégorie d’origine, dans le mois où il arrive. Jamais un revenu.' },
  { terme: 'Ce qui est entré, moins ce qui est sorti', texte: 'Entrées moins sorties de vos comptes courants et cartes, capital et épargne compris. Il se vérifie ainsi : entré moins sorti = variation des comptes chèques − variation de la marge − variation des soldes dus des cartes, chaque terme affiché. C’est le chiffre en tête partout.' },
  { terme: 'Sans compter le capital remboursé', texte: 'Revenus moins dépenses. Le capital remboursé et l’épargne n’y sont pas : ce sont des transferts vers votre valeur nette. Affiché en second.' },
  { terme: 'Valeur nette', texte: 'Actifs (immobilier à la dernière évaluation, placements au cours de clôture, soldes) moins dettes. Variation = revenus moins dépenses + rendement des placements + réévaluations + écart inexpliqué ; l’écart est toujours montré.' },
  { terme: 'Capital et intérêts', texte: 'Lus sur le relevé du prêt quand il les donne ; sinon calculés par l’échéancier (taux, solde, paiement) et marqués « estimé ».' },
  { terme: 'Dates', texte: 'Date d’achat pour les budgets et les analyses ; date d’inscription pour le contrôle des soldes. Les opérations « en attente » ne comptent jamais.' },
  { terme: 'Devises', texte: 'Tout en dollars canadiens. Un achat en devise compte au montant converti par la banque sur le relevé ; les frais de conversion forment une ligne à part.' },
  { terme: 'Biens', texte: 'Chaque opération peut porter un bien : le Duplex (un logement à vous, l’autre loué) ou le Chalet. Une part fixe (pro rata) s’applique aux frais communs du duplex, réglable dans Réglages.' },
  { terme: 'Futur', texte: 'Revenus et dépenses futurs en dollars d’aujourd’hui, inflation 2,1 % par an, affichée à côté de chaque projection. Les soldes de dettes futurs en dollars du contrat.' },
]

/** Comptes dont les mouvements forment le flux de trésorerie : chèques, cartes et marge. */
export const COMPTES_DU_FLUX = ['cheques', 'carte', 'marge'] as const

/** Ce que la règle comptable a besoin de savoir d'une opération. */
export type OpComptable = {
  dateOperation: string // AAAA-MM-JJ
  montantCents: number // signe vu du compte : négatif = sortie
  nature: Nature | null
  statut: 'actif' | 'remplace' | 'exclu' | 'en_attente_decision' | 'ventile'
  typeCompte: string
  categorieId?: string | null
}

/** Seules les opérations actives comptent : jamais une opération remplacée, exclue ou en attente. */
export const compte = (o: OpComptable) => o.statut === 'actif'

export const estRevenu = (n: Nature | null) => n === 'revenu'
/** Les intérêts sont une dépense ; le remboursement d'achat la diminue. */
export const estDepense = (n: Nature | null) => n === 'depense' || n === 'interets'
export const estHorsResultat = (n: Nature | null) => n === 'transfert' || n === 'capital' || n === 'epargne'

export const mois = (date: string) => date.slice(0, 7)

/** Flux de trésorerie : somme des mouvements des chèques, cartes et marge. Les virements entre eux s'annulent. */
export function flux(ops: OpComptable[]): number {
  return ops
    .filter(compte)
    .filter((o) => (COMPTES_DU_FLUX as readonly string[]).includes(o.typeCompte))
    .reduce((t, o) => t + o.montantCents, 0)
}

/** Revenus et dépenses d'un ensemble d'opérations (dépenses en positif, remboursements déduits). */
/**
 * Du résultat au flux : ce qui sépare les deux, ligne par ligne. Résultat + chaque ligne = flux, au cent près.
 * Les lignes : ce qui sort des comptes du flux sans être une dépense (capital, épargne, virements vers d'autres
 * comptes, mouvements pas encore classés), moins les revenus et dépenses passés par d'autres comptes.
 */
export const LIGNES_DU_PONT = {
  capital: 'Capital remboursé sur les prêts',
  epargne: 'Épargne et cotisations (REEE, REER, placements)',
  transfert: 'Virements avec vos autres comptes (prêts, placements)',
  'non-classe': 'Mouvements pas encore classés',
  ailleurs: 'Revenus et dépenses passés par d’autres comptes',
} as const
export type LignePont = keyof typeof LIGNES_DU_PONT

export function pont(ops: OpComptable[]): { cle: LignePont; cents: number }[] {
  const t: Record<LignePont, number> = { capital: 0, epargne: 0, transfert: 0, 'non-classe': 0, ailleurs: 0 }
  const resultat = (n: Nature | null) => estRevenu(n) || estDepense(n) || n === 'remboursement'
  for (const o of ops.filter(compte)) {
    const duFlux = (COMPTES_DU_FLUX as readonly string[]).includes(o.typeCompte)
    if (!duFlux) {
      if (resultat(o.nature)) t.ailleurs -= o.montantCents
      continue
    }
    if (resultat(o.nature)) continue
    if (o.nature === 'capital') t.capital += o.montantCents
    else if (o.nature === 'epargne') t.epargne += o.montantCents
    else if (o.nature === 'transfert') t.transfert += o.montantCents
    else t['non-classe'] += o.montantCents
  }
  return (Object.keys(t) as LignePont[]).map((cle) => ({ cle, cents: t[cle] })).filter((l) => l.cents !== 0)
}

export function revenusDepenses(ops: OpComptable[]): { revenus: number; depenses: number; resultat: number } {
  let revenus = 0
  let depenses = 0
  for (const o of ops.filter(compte)) {
    if (estRevenu(o.nature)) revenus += o.montantCents
    else if (estDepense(o.nature)) depenses -= o.montantCents
    else if (o.nature === 'remboursement') depenses -= o.montantCents
  }
  return { revenus, depenses, resultat: revenus - depenses }
}

/** Dépenses par catégorie et par mois d'achat ; un remboursement réduit sa catégorie dans le mois où il arrive. */
export function depensesParCategorieEtMois(ops: OpComptable[]): Map<string, Map<string, number>> {
  const r = new Map<string, Map<string, number>>()
  for (const o of ops.filter(compte)) {
    if (!estDepense(o.nature) && o.nature !== 'remboursement') continue
    const cat = o.categorieId ?? 'sans-categorie'
    const m = mois(o.dateOperation)
    const parMois = r.get(cat) ?? new Map<string, number>()
    parMois.set(m, (parMois.get(m) ?? 0) - o.montantCents)
    r.set(cat, parMois)
  }
  return r
}
