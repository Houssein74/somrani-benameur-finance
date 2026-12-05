// Lot 4 : les documents qui enrichissent (factures, polices, comptes de taxes, détail d'achat Amazon, reçus,
// travaux) et les placements (titres, positions, cours, change).
//
// Une pièce n'est jamais une dépense : elle s'attache à son paiement. Le lien vers l'opération est gardé sans clé
// étrangère, avec son empreinte (compte, date, montant, description) : la reprise du rejeu recrée les opérations,
// et le lien est retrouvé par l'empreinte. Pas de clé étrangère vers document non plus : une reprise ne casse jamais
// sur une pièce. Montants en cents, dates ISO.
import { sqliteTable, text, integer, real, primaryKey, index } from 'drizzle-orm/sqlite-core'

/** Les colonnes d'un lien vers une opération : son id, et de quoi la retrouver si elle est recréée. */
const lienOperation = (prefixe: string) => ({
  operationId: text(`${prefixe}_id`),
  opCompteId: text(`${prefixe}_compte_id`),
  opDate: text(`${prefixe}_date`),
  opMontantCents: integer(`${prefixe}_montant_cents`),
  opDescription: text(`${prefixe}_description`),
})
/** Le même lien, pour l'opération du remboursement d'un article (Amazon). */
const lienRemboursement = () => ({
  remboursementId: text('remboursement_id'),
  remboursementCompteId: text('remboursement_compte_id'),
  remboursementDate: text('remboursement_date'),
  remboursementMontantCents: integer('remboursement_montant_cents'),
  remboursementDescription: text('remboursement_description'),
})

/** La lecture d'un document par Claude pour en tirer une pièce : faite, sautée (et pourquoi), ou en échec. */
export const STATUTS_LECTURE_PIECE = ['lue', 'rien', 'sans_cle', 'plafond', 'erreur'] as const
export const lecturePiece = sqliteTable('lecture_piece', {
  documentId: text('document_id').primaryKey(),
  statut: text('statut', { enum: STATUTS_LECTURE_PIECE }).notNull(),
  genre: text('genre'), // facture, police, compte_taxes, recu, travaux, positions, autre
  quand: text('quand').notNull(),
  message: text('message'),
})

export const TYPES_FOURNISSEUR = ['electricite', 'telecom', 'internet', 'gaz', 'taxes', 'assurance', 'deneigement', 'entretien', 'travaux', 'autre'] as const
export const fournisseur = sqliteTable('fournisseur', {
  id: text('id').primaryKey(),
  nom: text('nom').notNull(),
  type: text('type', { enum: TYPES_FOURNISSEUR }).notNull().default('autre'),
  // Le texte de ses paiements sur vos relevés (« HYDRO-QUEBEC ») : appris ou corrigé par vous.
  motifPaiement: text('motif_paiement'),
})

/**
 * Une adresse desservie n'est jamais gardée : seule son empreinte, reliée au bien que vous avez choisi une fois.
 * bienId null = la famille (vos étages du duplex : 100 % famille, sans part louée).
 */
export const adresseBien = sqliteTable('adresse_bien', {
  empreinte: text('empreinte').primaryKey(),
  bienId: text('bien_id'),
  famille: integer('famille', { mode: 'boolean' }).notNull().default(false),
})

export const STATUTS_FACTURE = ['a_payer', 'payee', 'en_retard', 'creditee', 'a_venir'] as const
export const facture = sqliteTable(
  'facture',
  {
    id: text('id').primaryKey(),
    documentId: text('document_id'),
    fournisseurId: text('fournisseur_id').notNull(),
    // « service » (Hydro, Bell, Cooptel…) ou « travaux » (déneigement, rénovation…).
    genre: text('genre', { enum: ['service', 'travaux'] }).notNull().default('service'),
    compte4: text('compte_4'),
    date: text('date').notNull(),
    periodeDebut: text('periode_debut'),
    periodeFin: text('periode_fin'),
    description: text('description'),
    montantCents: integer('montant_cents').notNull(),
    taxesCents: integer('taxes_cents'),
    echeance: text('echeance'),
    bienId: text('bien_id'),
    // Rien attribué encore : l'adresse lue n'a pas de bien connu ; vous choisissez une fois.
    adresseEmpreinte: text('adresse_empreinte'),
    consommation: real('consommation'),
    unite: text('unite'), // kWh, m3, Go
    forfait: text('forfait'),
    statut: text('statut', { enum: STATUTS_FACTURE }).notNull().default('a_payer'),
    fraisRetardCents: integer('frais_retard_cents'),
    ...lienOperation('operation_paiement'),
    etiquetteId: text('etiquette_id'),
  },
  (t) => [index('facture_date').on(t.date)],
)

export const factureLigne = sqliteTable('facture_ligne', {
  id: text('id').primaryKey(),
  factureId: text('facture_id').notNull(),
  ligne: text('ligne').notNull(), // « Internet Fibe », « Cellulaire ··1234 »
  membre: text('membre'), // le prénom lu sur la facture, s'il y est
  libelle: text('libelle'),
  quantite: real('quantite'),
  unite: text('unite'),
  montantCents: integer('montant_cents').notNull(),
  ponctuel: integer('ponctuel', { mode: 'boolean' }).notNull().default(false),
})

export const TYPES_POLICE = ['habitation', 'auto', 'chalet', 'autre'] as const
export const police = sqliteTable('police', {
  id: text('id').primaryKey(),
  documentId: text('document_id'),
  type: text('type', { enum: TYPES_POLICE }).notNull(),
  assureur: text('assureur').notNull(),
  bienId: text('bien_id'),
  adresseEmpreinte: text('adresse_empreinte'),
  vehicule: text('vehicule'),
  debut: text('debut'),
  fin: text('fin'),
  primeCents: integer('prime_cents'),
  frequencePaiement: text('frequence_paiement', { enum: ['annuel', 'mensuel', 'autre'] }),
  franchiseCents: integer('franchise_cents'),
  protections: text('protections', { mode: 'json' }).$type<string[]>(),
  renouvellement: text('renouvellement'),
  motifPaiement: text('motif_paiement'),
  fait: text('fait'), // renouvellement traité (« C'est fait »)
})

export const compteTaxes = sqliteTable('compte_taxes', {
  id: text('id').primaryKey(),
  documentId: text('document_id'),
  organisme: text('organisme').notNull(),
  type: text('type', { enum: ['municipale', 'scolaire'] }).notNull(),
  bienId: text('bien_id'),
  adresseEmpreinte: text('adresse_empreinte'),
  annee: integer('annee').notNull(),
  totalCents: integer('total_cents').notNull(),
  // Évaluation foncière du rôle municipal : gardée à part, ne remplace jamais votre valeur marchande.
  evalTerrainCents: integer('eval_terrain_cents'),
  evalBatimentCents: integer('eval_batiment_cents'),
  evalTotalCents: integer('eval_total_cents'),
  motifPaiement: text('motif_paiement'),
})

export const versementTaxes = sqliteTable('versement_taxes', {
  id: text('id').primaryKey(),
  compteTaxesId: text('compte_taxes_id').notNull(),
  date: text('date').notNull(),
  montantCents: integer('montant_cents').notNull(),
  statut: text('statut', { enum: ['a_venir', 'a_payer', 'payee', 'en_retard'] }).notNull().default('a_venir'),
  ...lienOperation('operation_paiement'),
})

/** Détail d'achat (historique de commandes Amazon) : enrichit une dépense, n'en crée jamais. */
export const achatDetail = sqliteTable('achat_detail', {
  id: text('id').primaryKey(),
  documentId: text('document_id'),
  marchand: text('marchand').notNull(),
  commande: text('commande').notNull(),
  date: text('date').notNull(),
})

export const achatArticle = sqliteTable('achat_article', {
  id: text('id').primaryKey(),
  detailId: text('detail_id').notNull(),
  article: text('article').notNull(),
  quantite: integer('quantite').notNull().default(1),
  prixCents: integer('prix_cents').notNull(), // avant taxes, quantité comprise
  taxesCents: integer('taxes_cents').notNull().default(0),
  expedition: text('expedition'), // date d'expédition : un débit par expédition
  paiement: text('paiement'), // moyen de paiement tel qu'écrit (« Visa - 1234 », carte-cadeau…)
  categorieId: text('categorie_id'),
  bienId: text('bien_id'),
  etiquetteId: text('etiquette_id'),
  retourneLe: text('retourne_le'),
  rembourseCents: integer('rembourse_cents'),
  rembourseLe: text('rembourse_le'),
  ...lienOperation('operation'),
  ...lienRemboursement(),
})

export const NATURES_TRAVAUX = ['reparation', 'amelioration', 'a_trancher'] as const
export const travaux = sqliteTable('travaux', {
  id: text('id').primaryKey(),
  bienId: text('bien_id'), // vide : à attribuer (l'adresse des travaux n'est pas encore reliée à un bien)
  date: text('date').notNull(),
  description: text('description').notNull(),
  fournisseur: text('fournisseur'),
  montantCents: integer('montant_cents').notNull(),
  // Réparation (dépense de l'année) ou amélioration (ajoutée au coût du bien) : tranché avec votre fiscaliste.
  nature: text('nature', { enum: NATURES_TRAVAUX }).notNull().default('a_trancher'),
  factureId: text('facture_id'),
  documentId: text('document_id'),
  adresseEmpreinte: text('adresse_empreinte'),
  note: text('note'),
  ...lienOperation('operation'),
})

/** Un reçu (ou une autre pièce) attaché à une opération, comme pièce justificative. */
export const pieceJointe = sqliteTable('piece_jointe', {
  id: text('id').primaryKey(),
  documentId: text('document_id'),
  type: text('type', { enum: ['recu', 'police', 'compte_taxes', 'facture', 'travaux'] }).notNull(),
  marchand: text('marchand'),
  date: text('date'),
  montantCents: integer('montant_cents'),
  description: text('description'),
  finGarantie: text('fin_garantie'),
  bienId: text('bien_id'),
  ...lienOperation('operation'),
})

// Placements ---------------------------------------------------------------------------------------------------

export const titre = sqliteTable('titre', {
  id: text('id').primaryKey(), // « NASDAQ:AAPL », « TSX:NA », ou « FONDS:<nom normalisé> »
  symbole: text('symbole'),
  bourse: text('bourse'),
  devise: text('devise').notNull().default('CAD'),
  nom: text('nom').notNull(),
  // « twelvedata » : coté chaque soir ; « releve » : valeur du dernier relevé (fonds, titre sans source gratuite).
  source: text('source', { enum: ['twelvedata', 'releve'] }).notNull().default('releve'),
})

/** Ce qu'un compte détient d'un titre, à la date d'un relevé de placement. */
export const position = sqliteTable(
  'position',
  {
    compteId: text('compte_id').notNull(),
    titreId: text('titre_id').notNull(),
    date: text('date').notNull(),
    quantite: real('quantite').notNull(),
    valeurCents: integer('valeur_cents'), // valeur au relevé, en dollars canadiens
    documentId: text('document_id'),
  },
  (t) => [primaryKey({ columns: [t.compteId, t.titreId, t.date] })],
)

export const cours = sqliteTable(
  'cours',
  {
    titreId: text('titre_id').notNull(),
    date: text('date').notNull(),
    cloture: real('cloture').notNull(), // dans la devise du titre
  },
  (t) => [primaryKey({ columns: [t.titreId, t.date] })],
)

export const change = sqliteTable(
  'change',
  {
    date: text('date').notNull(),
    paire: text('paire').notNull(), // « USDCAD »
    taux: real('taux').notNull(),
  },
  (t) => [primaryKey({ columns: [t.date, t.paire] })],
)
