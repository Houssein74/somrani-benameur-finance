// Seconde lecture par Claude, pour les documents qui ne sont pas des relevés de compte : facture, police d'assurance,
// compte de taxes, reçu, facture de travaux ; et les positions d'un relevé de placement. Schéma et consignes à part :
// la lecture des relevés (et le cache du rejeu) ne changent pas. Même plafond mensuel, même table des coûts.
import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { z } from 'zod'

const Ligne = z.object({
  ligne: z.string().describe('« Internet Fibe », « Cellulaire ··1234 » (4 derniers chiffres du numéro), « Télé »…'),
  membre: z.string().nullable().describe('prénom de la personne de cette ligne, s’il est écrit ; sinon null'),
  libelle: z.string().nullable(),
  quantite: z.number().nullable(),
  unite: z.string().nullable(),
  montantCents: z.number().int().describe('total de la ligne avant taxes, en cents'),
  ponctuel: z.boolean().describe('frais ponctuel (itinérance, appareil, frais d’activation) plutôt que le forfait du mois'),
})

const Facture = z.object({
  fournisseur: z.string().describe('nom usuel : « Hydro-Québec », « Bell », « Cooptel », « Déneigement Untel »'),
  typeFournisseur: z.enum(['electricite', 'telecom', 'internet', 'gaz', 'taxes', 'assurance', 'deneigement', 'entretien', 'travaux', 'autre']),
  compte4: z.string().nullable().describe('4 derniers caractères du numéro de client ou de compte ; null sinon'),
  date: z.string().describe('date de la facture, AAAA-MM-JJ'),
  periodeDebut: z.string().nullable(),
  periodeFin: z.string().nullable(),
  description: z.string().nullable().describe('pour une facture de travaux : ce qui a été fait, en une phrase'),
  montantCents: z.number().int().describe('montant total à payer pour cette facture (taxes comprises), en cents ; sans le solde antérieur'),
  taxesCents: z.number().int().nullable(),
  echeance: z.string().nullable().describe('date limite de paiement, AAAA-MM-JJ'),
  adresseDesservie: z.string().nullable().describe('adresse du lieu desservi ou des travaux, telle qu’écrite ; elle ne sera pas gardée'),
  consommation: z.number().nullable().describe('électricité en kWh, eau ou gaz en m3, données en Go'),
  unite: z.enum(['kWh', 'm3', 'Go']).nullable(),
  forfait: z.string().nullable(),
  fraisRetardCents: z.number().int().nullable(),
  lignes: z.array(Ligne).describe('Bell et autres factures unifiées : une ligne par service (Internet, chaque cellulaire) ; sinon []'),
  versements: z.array(z.object({ date: z.string(), montantCents: z.number().int() })).describe('contrat payé en plusieurs fois (déneigement) : chaque versement prévu ; sinon []'),
})

const Police = z.object({
  type: z.enum(['habitation', 'auto', 'chalet', 'autre']),
  assureur: z.string(),
  vehicule: z.string().nullable().describe('marque, modèle et année du véhicule assuré, sans numéro de série'),
  adresseAssuree: z.string().nullable().describe('adresse du bien assuré ; elle ne sera pas gardée'),
  debut: z.string().nullable(),
  fin: z.string().nullable(),
  primeAnnuelleCents: z.number().int().nullable().describe('prime totale pour la période de la police, taxes comprises'),
  frequencePaiement: z.enum(['annuel', 'mensuel', 'autre']).nullable(),
  franchiseCents: z.number().int().nullable().describe('franchise principale'),
  protections: z.array(z.string()).describe('jusqu’à 8 protections principales, en quelques mots chacune'),
  renouvellement: z.string().nullable().describe('date de renouvellement, AAAA-MM-JJ'),
})

const Taxes = z.object({
  organisme: z.string().describe('municipalité ou centre de services scolaire'),
  type: z.enum(['municipale', 'scolaire']),
  annee: z.number().int(),
  adresseImmeuble: z.string().nullable().describe('adresse de l’immeuble taxé ; elle ne sera pas gardée'),
  totalCents: z.number().int(),
  versements: z.array(z.object({ date: z.string(), montantCents: z.number().int() })),
  evalTerrainCents: z.number().int().nullable(),
  evalBatimentCents: z.number().int().nullable(),
  evalTotalCents: z.number().int().nullable(),
})

const Recu = z.object({
  marchand: z.string(),
  date: z.string(),
  montantCents: z.number().int().describe('total payé, taxes comprises'),
  articles: z.array(z.string()).describe('jusqu’à 10 articles, en quelques mots'),
  finGarantie: z.string().nullable().describe('date de fin de garantie si elle est écrite, AAAA-MM-JJ'),
})

const Position = z.object({
  compte: z.string().describe('numéro du compte de placement tel qu’écrit ; Boussole n’en garde que les 4 derniers caractères'),
  nom: z.string().describe('nom du titre ou du fonds'),
  symbole: z.string().nullable().describe('symbole boursier (« AAPL », « NA ») ; null pour un fonds sans symbole'),
  bourse: z.string().nullable().describe('« NASDAQ », « NYSE », « TSX »… ; null si inconnu'),
  devise: z.enum(['CAD', 'USD']),
  quantite: z.number(),
  valeurCadCents: z.number().int().nullable().describe('valeur marchande en dollars canadiens à la date du relevé, en cents'),
})

export const SchemaPiece = z.object({
  genre: z.enum(['facture', 'travaux', 'police', 'compte_taxes', 'recu', 'positions', 'autre']),
  facture: Facture.nullable(),
  police: Police.nullable(),
  taxes: Taxes.nullable(),
  recu: Recu.nullable(),
  date: z.string().nullable().describe('date des positions, AAAA-MM-JJ'),
  positions: z.array(Position),
})
export type Piece = z.infer<typeof SchemaPiece>

export const CONSIGNES_PIECE = `Tu lis un document d'une famille du Québec pour Boussole, son app de finances. Rends ce que dit le document, sans rien inventer ni calculer ce qui n'y est pas écrit. Montants en cents (entiers, positifs). Dates AAAA-MM-JJ.

genre :
- facture : facture de service (électricité, téléphone, Internet, gaz…). Remplis facture.
- travaux : facture ou soumission acceptée de travaux, d'entretien ou de déneigement. Remplis facture (typeFournisseur travaux, entretien ou deneigement ; description = ce qui a été fait).
- police : contrat ou avis de renouvellement d'assurance. Remplis police.
- compte_taxes : compte de taxes municipales ou scolaires. Remplis taxes, avec chaque versement et l'évaluation foncière si elle est écrite.
- recu : reçu de caisse ou de paiement. Remplis recu.
- positions : relevé de placement ; positions = chaque titre ou fonds détenu, compte par compte ; date = date des positions.
- autre : tout le reste ; tous les champs à null et positions = [].
Les champs qui ne correspondent pas au genre sont null (positions = [] hors relevé de placement).

Confidentialité : ne recopie jamais un numéro de compte complet (seulement les 4 derniers caractères, dans compte4 ou compte), ni un numéro d'assurance sociale, de permis ou de série. Les adresses ne servent qu'à reconnaître le bien et ne sont pas gardées.`

export type FichierPiece = { bloc: Anthropic.Beta.Messages.BetaContentBlockParam; nom: string; indice?: string }
export type ReponsePiece = { piece: Piece | null; arret: string | null; modeleServi: string; entree: number; sortie: number }
export type AppelerPiece = (r: { modele: string; systeme: string; contenu: Anthropic.Beta.Messages.BetaContentBlockParam[] }) => Promise<ReponsePiece>

export function appelerPieceAvecCle(cle: string): AppelerPiece {
  const client = new Anthropic({ apiKey: cle, maxRetries: 2 })
  return async ({ modele, systeme, contenu }) => {
    const repli = modele.startsWith('claude-sonnet') ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}
    const r = await client.beta.messages.parse({
      model: modele,
      max_tokens: 8000,
      system: systeme,
      output_config: { effort: 'medium', format: betaZodOutputFormat(SchemaPiece) },
      messages: [{ role: 'user', content: contenu }],
      ...repli,
    })
    return {
      piece: r.parsed_output ?? null,
      arret: r.stop_reason,
      modeleServi: r.model,
      entree: r.usage.input_tokens + (r.usage.cache_read_input_tokens ?? 0) + (r.usage.cache_creation_input_tokens ?? 0),
      sortie: r.usage.output_tokens,
    }
  }
}
