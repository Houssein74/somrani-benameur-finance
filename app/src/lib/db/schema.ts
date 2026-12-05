// Schéma SQLite de Boussole (étape 1 : fondations).
// Montants en cents (entiers), dates ISO (texte), identifiants texte.
// Toute modification d'une donnée de la famille passe par le journal (src/lib/journal.ts).
import { sqliteTable, text, integer, real, primaryKey, index } from 'drizzle-orm/sqlite-core'

export const membre = sqliteTable('membre', {
  id: text('id').primaryKey(), // « houssein », « ferdaous »
  nom: text('nom').notNull(),
  // Login Tailscale : jamais dans le code ni dans le dépôt, il vient de la variable MEMBRES.
  theme: text('theme', { enum: ['auto', 'clair', 'sombre'] }).notNull().default('auto'),
  actif: integer('actif', { mode: 'boolean' }).notNull().default(false),
})

export const bien = sqliteTable('bien', {
  id: text('id').primaryKey(), // « duplex », « chalet »
  nom: text('nom').notNull(),
  // Part locative appliquée aux frais communs (duplex : 1/3 = 3333 dix-millièmes).
  proRataLocatif: integer('pro_rata_locatif').notNull().default(0),
  usageLocatifPct: integer('usage_locatif_pct').notNull().default(0),
  // Coût fiscal (achat + rénovations), en cents ; sert au simulateur.
  coutFiscal: integer('cout_fiscal'),
  actif: integer('actif', { mode: 'boolean' }).notNull().default(true),
})

export const TYPES_COMPTE = ['cheques', 'carte', 'marge', 'hypotheque', 'pret', 'cri', 'reer', 'reee', 'celi', 'courtage', 'rente'] as const

export const compte = sqliteTable('compte', {
  id: text('id').primaryKey(),
  institution: text('institution').notNull(),
  nom: text('nom').notNull(),
  type: text('type', { enum: TYPES_COMPTE }).notNull(),
  titulaire: text('titulaire').references(() => membre.id), // null = conjoint
  derniers4: text('derniers_4'),
  devise: text('devise').notNull().default('CAD'),
  bienId: text('bien_id').references(() => bien.id),
  jourCycle: integer('jour_cycle'),
  releveAttendu: integer('releve_attendu', { mode: 'boolean' }).notNull().default(true),
  actif: integer('actif', { mode: 'boolean' }).notNull().default(true),
})

export const dette = sqliteTable('dette', {
  compteId: text('compte_id').primaryKey().references(() => compte.id),
  taux: real('taux'), // en %, ex. 3.75
  typeTaux: text('type_taux', { enum: ['fixe', 'variable'] }),
  paiementCents: integer('paiement_cents'),
  frequence: text('frequence', { enum: ['mensuel', 'aux_deux_semaines', 'hebdomadaire'] }),
  finTerme: text('fin_terme'),
  finAmortissement: text('fin_amortissement'),
  limiteCents: integer('limite_cents'),
  // Le texte des paiements de ce prêt sur le relevé du compte qui paie (« PRET HYUNDAI ») : sert à estimer capital et intérêts.
  motifPaiement: text('motif_paiement'),
  // Début du prêt : les paiements d'avant (un ancien prêt au même texte, comme une voiture d'avant) restent entiers.
  debut: text('debut'),
})

export const NATURES = ['depense', 'revenu', 'transfert', 'remboursement', 'capital', 'interets', 'epargne'] as const
export type Nature = (typeof NATURES)[number]

export const categorie = sqliteTable('categorie', {
  id: text('id').primaryKey(),
  nom: text('nom').notNull(),
  groupe: text('groupe').notNull(),
  nature: text('nature', { enum: NATURES }).notNull(),
  description: text('description'),
  ordre: integer('ordre').notNull().default(0),
  actif: integer('actif', { mode: 'boolean' }).notNull().default(true),
})

export const marchand = sqliteTable('marchand', {
  id: text('id').primaryKey(),
  nom: text('nom').notNull(),
  cleNormalisee: text('cle_normalisee').notNull().unique(),
  categorieDefaut: text('categorie_defaut').references(() => categorie.id),
  // Qui a choisi la catégorie : « vous », « claude » (sans catégorie : Claude n'a pas su), « classeur ». Vide : personne.
  classePar: text('classe_par', { enum: ['vous', 'claude', 'classeur'] }),
})

export const STATUTS_OPERATION = ['actif', 'remplace', 'exclu', 'en_attente_decision', 'ventile'] as const

export const operation = sqliteTable(
  'operation',
  {
    id: text('id').primaryKey(),
    compteId: text('compte_id').notNull().references(() => compte.id),
    documentId: text('document_id'),
    rang: integer('rang'),
    dateOperation: text('date_operation').notNull(),
    dateInscription: text('date_inscription'),
    montantCents: integer('montant_cents').notNull(), // négatif = sortie du compte
    deviseOrigine: text('devise_origine'),
    montantOrigineCents: integer('montant_origine_cents'),
    descriptionMasquee: text('description_masquee').notNull(),
    marchandId: text('marchand_id').references(() => marchand.id),
    categorieId: text('categorie_id').references(() => categorie.id),
    nature: text('nature', { enum: NATURES }),
    bienId: text('bien_id').references(() => bien.id),
    carte4: text('carte_4'),
    statut: text('statut', { enum: STATUTS_OPERATION }).notNull().default('actif'),
    prioriteSource: integer('priorite_source').notNull().default(0),
    empreinte: text('empreinte'),
    confiance: real('confiance'),
    regleId: text('regle_id'),
    groupeTransfert: text('groupe_transfert'),
    parentId: text('parent_id'),
    note: text('note'),
    deposePar: text('depose_par').references(() => membre.id),
  },
  (t) => [index('operation_date').on(t.dateOperation), index('operation_compte').on(t.compteId)],
)

export const etiquette = sqliteTable('etiquette', {
  id: text('id').primaryKey(),
  nom: text('nom').notNull(),
  fiscale: integer('fiscale', { mode: 'boolean' }).notNull().default(false),
})

export const operationEtiquette = sqliteTable(
  'operation_etiquette',
  {
    operationId: text('operation_id').notNull().references(() => operation.id),
    etiquetteId: text('etiquette_id').notNull().references(() => etiquette.id),
  },
  (t) => [primaryKey({ columns: [t.operationId, t.etiquetteId] })],
)

export const regle = sqliteTable('regle', {
  id: text('id').primaryKey(),
  condition: text('condition', { mode: 'json' }).notNull(),
  action: text('action', { mode: 'json' }).notNull(),
  priorite: integer('priorite').notNull().default(100),
  origine: text('origine', { enum: ['vous', 'apprise', 'mcp'] }).notNull().default('vous'),
  nbAppliquee: integer('nb_appliquee').notNull().default(0),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
})

// Un abonnement : un prélèvement récurrent repéré dans les relevés (ou ajouté à la main) et ce que vous en avez décidé.
export const STATUTS_ABONNEMENT = ['actif', 'a_annuler', 'a_bloquer', 'annule'] as const
export const abonnement = sqliteTable('abonnement', {
  id: text('id').primaryKey(),
  marchandId: text('marchand_id').notNull().unique().references(() => marchand.id),
  statut: text('statut', { enum: STATUTS_ABONNEMENT }).notNull().default('actif'),
  /** Date du dernier changement de statut : un prélèvement après elle, sur un service annulé, « revient ». */
  depuis: text('depuis').notNull(),
  note: text('note'),
  aLaMain: integer('a_la_main', { mode: 'boolean' }).notNull().default(false),
})

// Un budget : un plafond par catégorie de dépense, au mois (épicerie) ou sur 12 mois glissants (voyages, magasinage).
// Les montants sont ceux que vous entrez dans l'app : jamais dans le code.
export const PERIODES_BUDGET = ['mois', 'an'] as const
export const budget = sqliteTable('budget', {
  categorieId: text('categorie_id').primaryKey().references(() => categorie.id),
  periode: text('periode', { enum: PERIODES_BUDGET }).notNull(),
  montantCents: integer('montant_cents').notNull(),
  depuis: text('depuis').notNull(),
})

// Les frais d'un bien (chalet, duplex) : ceux que vous connaissez (taxes, assurance, Hydro…) et ceux que les relevés montrent.
// Un frais a un montant déclaré (au mois ou à l'an), un texte qui reconnaît ses paiements dans les relevés, ou les deux :
// quand des paiements sont trouvés sur 12 mois, ils comptent ; sinon, le montant déclaré. Les montants viennent de l'app.
export const fraisBien = sqliteTable('frais_bien', {
  id: text('id').primaryKey(),
  bienId: text('bien_id').notNull().references(() => bien.id),
  nom: text('nom').notNull(),
  montantCents: integer('montant_cents'),
  periode: text('periode', { enum: PERIODES_BUDGET }).notNull().default('an'),
  motif: text('motif'),
  ordre: integer('ordre').notNull().default(0),
})

// Les paiements d'un frais, choisis par vous dans les relevés. Reconnus par leur empreinte (compte, date, montant, texte)
// et non par l'id de l'opération : le lien survit à une relecture des relevés et à une reprise du rejeu.
// « lie » : ce paiement est ce frais ; « exclu » : ce paiement, proposé comme semblable, n'en est pas.
export const fraisPaiement = sqliteTable(
  'frais_paiement',
  {
    id: text('id').primaryKey(),
    fraisId: text('frais_id').notNull().references(() => fraisBien.id),
    compteId: text('compte_id').notNull(),
    date: text('date').notNull(),
    montantCents: integer('montant_cents').notNull(),
    description: text('description').notNull(),
    choix: text('choix', { enum: ['lie', 'exclu'] }).notNull(),
  },
  (t) => [index('frais_paiement_frais').on(t.fraisId)],
)

export const solde = sqliteTable(
  'solde',
  {
    compteId: text('compte_id').notNull().references(() => compte.id),
    date: text('date').notNull(),
    soldeCents: integer('solde_cents').notNull(),
    documentId: text('document_id'),
  },
  (t) => [primaryKey({ columns: [t.compteId, t.date] })],
)

export const evaluation = sqliteTable(
  'evaluation',
  {
    bienId: text('bien_id').notNull().references(() => bien.id),
    date: text('date').notNull(),
    valeurCents: integer('valeur_cents').notNull(),
    source: text('source', { enum: ['evaluation', 'estimation', 'role_municipal'] }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.bienId, t.date] })],
)

// Un scénario enregistré garde ses leviers ET ses hypothèses (décision du 4 déc.).
export const scenario = sqliteTable('scenario', {
  id: text('id').primaryKey(),
  nom: text('nom').notNull(),
  leviers: text('leviers', { mode: 'json' }).notNull(),
  hypotheses: text('hypotheses', { mode: 'json' }).notNull(),
  versionMoteur: text('version_moteur').notNull(),
  resultats: text('resultats', { mode: 'json' }),
  creePar: text('cree_par').references(() => membre.id),
  creeLe: text('cree_le').notNull(),
  epingle: integer('epingle', { mode: 'boolean' }).notNull().default(false),
})

export const parametre = sqliteTable('parametre', {
  cle: text('cle').primaryKey(),
  valeur: text('valeur', { mode: 'json' }).notNull(),
})

export const journal = sqliteTable(
  'journal',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    quand: text('quand').notNull(),
    qui: text('qui').notNull(), // id du membre, « mcp » ou « systeme »
    action: text('action').notNull(), // creer, modifier, supprimer, annuler
    entite: text('entite').notNull(), // nom de la table
    entiteId: text('entite_id').notNull(),
    avant: text('avant', { mode: 'json' }),
    apres: text('apres', { mode: 'json' }),
    resume: text('resume').notNull(),
    annulePar: integer('annule_par'),
  },
  (t) => [index('journal_entite').on(t.entite, t.entiteId)],
)

// Étape 2 : ingestion ------------------------------------------------------------------------------------

// recu : en file · en_lecture · a_verifier : lu mais retenu (solde, compte inconnu) · publie · non_lu : format
// pas encore lu par Boussole · retire : retiré par vous · echec : erreur technique, voir « raison ».
// « reference » : lu, mais rien à publier (relevé de retraite, avis, rapport de crédit) ; gardé avec ce qu'il dit.
export const STATUTS_DOCUMENT = ['recu', 'en_lecture', 'a_verifier', 'publie', 'reference', 'non_lu', 'retire', 'echec'] as const

export const document = sqliteTable(
  'document',
  {
    id: text('id').primaryKey(),
    sha256: text('sha256').notNull().unique(),
    nomOriginal: text('nom_original').notNull(),
    mime: text('mime'),
    taille: integer('taille').notNull(),
    genre: text('genre').notNull(), // pdf, csv, xlsx, image…
    cheminArchive: text('chemin_archive').notNull(), // relatif au dossier des données
    pages: integer('pages'),
    lecteur: text('lecteur'),
    institution: text('institution'),
    typeDocument: text('type_document'),
    dateReleve: text('date_releve'),
    periodeDebut: text('periode_debut'),
    periodeFin: text('periode_fin'),
    statut: text('statut', { enum: STATUTS_DOCUMENT }).notNull().default('recu'),
    source: text('source', { enum: ['depot', 'partage'] }).notNull().default('depot'),
    deposePar: text('depose_par').references(() => membre.id),
    recuLe: text('recu_le').notNull(),
    traiteLe: text('traite_le'),
    confiance: real('confiance'),
    raison: text('raison'),
    // Le relevé lu et masqué, gardé pour publier après une décision sans relire le fichier.
    lu: text('lu', { mode: 'json' }),
    controles: text('controles', { mode: 'json' }),
  },
  (t) => [index('document_statut').on(t.statut)],
)

export const tache = sqliteTable('tache', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  type: text('type').notNull(), // « lire_document »
  documentId: text('document_id').references(() => document.id),
  etat: text('etat', { enum: ['attente', 'en_cours', 'faite', 'erreur'] }).notNull().default('attente'),
  essais: integer('essais').notNull().default(0),
  creeLe: text('cree_le').notNull(),
  debut: text('debut'),
  fin: text('fin'),
  message: text('message'),
})

export const TYPES_A_VERIFIER = ['compte_inconnu', 'solde', 'doublon', 'lecture'] as const

export const aVerifier = sqliteTable('a_verifier', {
  id: text('id').primaryKey(),
  type: text('type', { enum: TYPES_A_VERIFIER }).notNull(),
  documentId: text('document_id').references(() => document.id),
  operationId: text('operation_id'),
  titre: text('titre').notNull(),
  detail: text('detail'),
  donnees: text('donnees', { mode: 'json' }),
  creeLe: text('cree_le').notNull(),
  resoluLe: text('resolu_le'),
  resolution: text('resolution'),
  resoluPar: text('resolu_par'),
})

/** Chaque lecture par Claude, avec son coût : l'écran Réglages › Claude en fait le total du mois. */
export const appelIa = sqliteTable('appel_ia', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  quand: text('quand').notNull(),
  documentId: text('document_id').references(() => document.id),
  modele: text('modele').notNull(),
  entree: integer('entree').notNull(), // jetons
  sortie: integer('sortie').notNull(),
  coutMicro: integer('cout_micro').notNull(), // millionièmes de dollar US
  resultat: text('resultat', { enum: ['ok', 'refus', 'erreur'] }).notNull(),
})

// Lot 4 : documents qui enrichissent et placements (tables dans un fichier à part).
export * from './schema-documents'
// Lot 5 : Aujourd'hui, rappels, accès et MCP (fichier à part pour éviter les conflits entre lots).
export * from './schema-aujourdhui'
