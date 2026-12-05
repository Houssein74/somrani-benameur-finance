// Classement à l'arrivée : motifs connus (virements, paies, intérêts…), puis l'habitude du marchand.
// Ce qui reste n'a pas de catégorie et se classe dans Transactions ; rien ne bloque.
import type { Nature } from '../db/schema'

/** Clé d'un marchand : majuscules sans accents, sans numéros de succursale ni références. */
export function cleMarchand(texte: string): string {
  return texte
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/··\d{4}/g, ' ')
    .replace(/#\s*\S+/g, ' ')
    .split(/\s+/)
    .filter((m) => m && !/\d/.test(m) && !/^[-*/.]+$/.test(m))
    .join(' ')
    .replace(/[*/.\-]+$/g, '')
    .trim()
}

type Motif = { re: RegExp; categorie: string; nature: Nature; transfert?: 'fort' | 'faible' }

// « fort » : c'est un mouvement entre vos comptes même sans partenaire trouvé (transfert présumé).
// « faible » : peut être un virement à vous-même, ou à quelqu'un d'autre ; transfert seulement si l'autre moitié est trouvée.
export const MOTIFS: Motif[] = [
  { re: /PAIEMENT RECU MERCI|PAYMENT - THANK YOU|PAIEMENT - MERCI/i, categorie: 'paiement-carte', nature: 'transfert', transfert: 'fort' },
  { re: /PROTEC\. DECOUVERT|PROT\.DEC\./i, categorie: 'avance-marge', nature: 'transfert', transfert: 'fort' },
  { re: /MOBILE VIREMENT MC|VIREMENT MC\b/i, categorie: 'paiement-carte', nature: 'transfert', transfert: 'fort' },
  { re: /MOBILE VIR\.(CR|DEBIT)|VIR\. ENTRE COMPTES|TFR|Virement par Banque en direct/i, categorie: 'virement', nature: 'transfert', transfert: 'fort' },
  { re: /VARIATION DE CAPITAL/i, categorie: 'capital', nature: 'capital', transfert: 'fort' },
  { re: /VIREMENT INTERAC|Virement envoyé|Virement reçu|VIREMENT/i, categorie: 'virement', nature: 'transfert', transfert: 'faible' },
  { re: /DEPOT SALAIRE|Dépôt de paie|PAIE /i, categorie: 'paie', nature: 'revenu' },
  { re: /INTERETS A PAYER|Intérêts sur découvert|INTERETS? (SUR|FACTURES?)|FRAIS D.INTERET/i, categorie: 'interets', nature: 'interets' },
  { re: /Frais mensuels|FRAIS ANNUELS|G\/FR\. DEV\. ETR\.|PLUS - FA|FRAIS DE SERVICE/i, categorie: 'frais', nature: 'depense' },
  { re: /Retrait GAB|G\/RET\.|RETRAIT/i, categorie: 'comptant', nature: 'depense' },
  { re: /Soutien aux Enfants|ALLOC|REMB\. IMPOT|IMPOT FED|GST|TPS/i, categorie: 'impot-retour', nature: 'revenu' },
]

export function motif(description: string): Motif | null {
  return MOTIFS.find((m) => m.re.test(description)) ?? null
}
