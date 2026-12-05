// Tables du lot 5 : Aujourd'hui (détecteurs, insights), rappels, accès et MCP.
// Réexportées par schema.ts ; montants en cents, dates ISO.
import { sqliteTable, text, integer, real, index } from 'drizzle-orm/sqlite-core'

// Un élément trouvé par un détecteur, et ce qu'il est devenu. La clé est stable d'un jour à l'autre
// (« echeance:renouvellement:<compte> ») : c'est elle qui porte la nouveauté, les affichages et « C'est fait ».
export const STATUTS_DETECTION = ['ouvert', 'fait', 'ignore', 'resolu'] as const
export const detection = sqliteTable(
  'detection',
  {
    id: text('id').primaryKey(), // = détecteur:clé
    detecteur: text('detecteur').notNull(),
    cle: text('cle').notNull(),
    genre: text('genre', { enum: ['echeance', 'observation', 'recommandation'] }).notNull(),
    titre: text('titre').notNull(),
    // Texte du gabarit ; « texte » est la phrase rédigée par Claude à partir des mêmes chiffres, s'il y en a une.
    gabarit: text('gabarit').notNull(),
    texte: text('texte'),
    empreinteTexte: text('empreinte_texte'),
    pourquoi: text('pourquoi').notNull(),
    donnees: text('donnees', { mode: 'json' }),
    lien: text('lien'),
    date: text('date'), // échéance, s'il y en a une
    impactCents: integer('impact_cents').notNull().default(0),
    urgence: real('urgence').notNull().default(0),
    confiance: real('confiance').notNull().default(1),
    nouveaute: real('nouveaute').notNull().default(1),
    score: real('score').notNull().default(0),
    statut: text('statut', { enum: STATUTS_DETECTION }).notNull().default('ouvert'),
    premiereLe: text('premiere_le').notNull(),
    trouveLe: text('trouve_le').notNull(), // dernier jour où le détecteur l'a encore trouvé
    vueLe: text('vue_le'), // dernier jour où il était dans les 5 éléments affichés
    nbAffichages: integer('nb_affichages').notNull().default(0),
    montantVuCents: integer('montant_vu_cents'),
    faitLe: text('fait_le'),
    faitPar: text('fait_par'),
    notifieLe: text('notifie_le'),
  },
  (t) => [index('detection_statut').on(t.statut, t.score)],
)

// Le réglage de chaque détecteur : poids et multiplicateur du seuil (« Ne plus me montrer ce genre de chose »).
export const reglageDetecteur = sqliteTable('reglage_detecteur', {
  detecteur: text('detecteur').primaryKey(),
  poids: real('poids').notNull().default(1),
  multiplicateurSeuil: real('multiplicateur_seuil').notNull().default(1),
  actif: integer('actif', { mode: 'boolean' }).notNull().default(true),
  note: text('note'),
})

// Un rappel daté que vous ajoutez (cotisation, renouvellement, rendez-vous) : le détecteur Échéance le montre
// 30 jours avant, jusqu'à « C'est fait ».
export const rappel = sqliteTable('rappel', {
  id: text('id').primaryKey(),
  titre: text('titre').notNull(),
  date: text('date').notNull(),
  montantCents: integer('montant_cents'),
  note: text('note'),
  lien: text('lien'),
  source: text('source', { enum: ['vous', 'mcp', 'systeme'] }).notNull().default('vous'),
  creePar: text('cree_par'),
  creeLe: text('cree_le').notNull(),
  faitLe: text('fait_le'),
  envoyeWebhook: text('envoye_webhook'),
})

// Dernière visite de chaque membre (écran Accès) : jour et genre d'appareil, rien d'autre.
export const accesMembre = sqliteTable('acces_membre', {
  membreId: text('membre_id').primaryKey(),
  vuLe: text('vu_le').notNull(),
  appareil: text('appareil'),
})

// Chaque appel d'un outil MCP (Claude Desktop) : quand, qui, quel outil, ce qui a été demandé, combien de lignes.
export const appelMcp = sqliteTable('appel_mcp', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  quand: text('quand').notNull(),
  qui: text('qui').notNull(),
  outil: text('outil').notNull(),
  demande: text('demande'),
  lignes: integer('lignes'),
  resultat: text('resultat', { enum: ['ok', 'erreur', 'refus'] }).notNull(),
})
