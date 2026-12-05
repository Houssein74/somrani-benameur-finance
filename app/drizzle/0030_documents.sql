CREATE TABLE `achat_article` (
	`id` text PRIMARY KEY NOT NULL,
	`detail_id` text NOT NULL,
	`article` text NOT NULL,
	`quantite` integer DEFAULT 1 NOT NULL,
	`prix_cents` integer NOT NULL,
	`taxes_cents` integer DEFAULT 0 NOT NULL,
	`expedition` text,
	`paiement` text,
	`categorie_id` text,
	`bien_id` text,
	`etiquette_id` text,
	`retourne_le` text,
	`rembourse_cents` integer,
	`rembourse_le` text,
	`operation_id` text,
	`operation_compte_id` text,
	`operation_date` text,
	`operation_montant_cents` integer,
	`operation_description` text,
	`remboursement_id` text,
	`remboursement_compte_id` text,
	`remboursement_date` text,
	`remboursement_montant_cents` integer,
	`remboursement_description` text
);
--> statement-breakpoint
CREATE TABLE `achat_detail` (
	`id` text PRIMARY KEY NOT NULL,
	`document_id` text,
	`marchand` text NOT NULL,
	`commande` text NOT NULL,
	`date` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `adresse_bien` (
	`empreinte` text PRIMARY KEY NOT NULL,
	`bien_id` text,
	`famille` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `change` (
	`date` text NOT NULL,
	`paire` text NOT NULL,
	`taux` real NOT NULL,
	PRIMARY KEY(`date`, `paire`)
);
--> statement-breakpoint
CREATE TABLE `compte_taxes` (
	`id` text PRIMARY KEY NOT NULL,
	`document_id` text,
	`organisme` text NOT NULL,
	`type` text NOT NULL,
	`bien_id` text,
	`adresse_empreinte` text,
	`annee` integer NOT NULL,
	`total_cents` integer NOT NULL,
	`eval_terrain_cents` integer,
	`eval_batiment_cents` integer,
	`eval_total_cents` integer,
	`motif_paiement` text
);
--> statement-breakpoint
CREATE TABLE `cours` (
	`titre_id` text NOT NULL,
	`date` text NOT NULL,
	`cloture` real NOT NULL,
	PRIMARY KEY(`titre_id`, `date`)
);
--> statement-breakpoint
CREATE TABLE `facture` (
	`id` text PRIMARY KEY NOT NULL,
	`document_id` text,
	`fournisseur_id` text NOT NULL,
	`genre` text DEFAULT 'service' NOT NULL,
	`compte_4` text,
	`date` text NOT NULL,
	`periode_debut` text,
	`periode_fin` text,
	`description` text,
	`montant_cents` integer NOT NULL,
	`taxes_cents` integer,
	`echeance` text,
	`bien_id` text,
	`adresse_empreinte` text,
	`consommation` real,
	`unite` text,
	`forfait` text,
	`statut` text DEFAULT 'a_payer' NOT NULL,
	`frais_retard_cents` integer,
	`operation_paiement_id` text,
	`operation_paiement_compte_id` text,
	`operation_paiement_date` text,
	`operation_paiement_montant_cents` integer,
	`operation_paiement_description` text,
	`etiquette_id` text
);
--> statement-breakpoint
CREATE INDEX `facture_date` ON `facture` (`date`);--> statement-breakpoint
CREATE TABLE `facture_ligne` (
	`id` text PRIMARY KEY NOT NULL,
	`facture_id` text NOT NULL,
	`ligne` text NOT NULL,
	`membre` text,
	`libelle` text,
	`quantite` real,
	`unite` text,
	`montant_cents` integer NOT NULL,
	`ponctuel` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `fournisseur` (
	`id` text PRIMARY KEY NOT NULL,
	`nom` text NOT NULL,
	`type` text DEFAULT 'autre' NOT NULL,
	`motif_paiement` text
);
--> statement-breakpoint
CREATE TABLE `lecture_piece` (
	`document_id` text PRIMARY KEY NOT NULL,
	`statut` text NOT NULL,
	`genre` text,
	`quand` text NOT NULL,
	`message` text
);
--> statement-breakpoint
CREATE TABLE `piece_jointe` (
	`id` text PRIMARY KEY NOT NULL,
	`document_id` text,
	`type` text NOT NULL,
	`marchand` text,
	`date` text,
	`montant_cents` integer,
	`description` text,
	`fin_garantie` text,
	`bien_id` text,
	`operation_id` text,
	`operation_compte_id` text,
	`operation_date` text,
	`operation_montant_cents` integer,
	`operation_description` text
);
--> statement-breakpoint
CREATE TABLE `police` (
	`id` text PRIMARY KEY NOT NULL,
	`document_id` text,
	`type` text NOT NULL,
	`assureur` text NOT NULL,
	`bien_id` text,
	`adresse_empreinte` text,
	`vehicule` text,
	`debut` text,
	`fin` text,
	`prime_cents` integer,
	`frequence_paiement` text,
	`franchise_cents` integer,
	`protections` text,
	`renouvellement` text,
	`motif_paiement` text,
	`fait` text
);
--> statement-breakpoint
CREATE TABLE `position` (
	`compte_id` text NOT NULL,
	`titre_id` text NOT NULL,
	`date` text NOT NULL,
	`quantite` real NOT NULL,
	`valeur_cents` integer,
	`document_id` text,
	PRIMARY KEY(`compte_id`, `titre_id`, `date`)
);
--> statement-breakpoint
CREATE TABLE `titre` (
	`id` text PRIMARY KEY NOT NULL,
	`symbole` text,
	`bourse` text,
	`devise` text DEFAULT 'CAD' NOT NULL,
	`nom` text NOT NULL,
	`source` text DEFAULT 'releve' NOT NULL
);
--> statement-breakpoint
CREATE TABLE `travaux` (
	`id` text PRIMARY KEY NOT NULL,
	`bien_id` text,
	`date` text NOT NULL,
	`description` text NOT NULL,
	`fournisseur` text,
	`montant_cents` integer NOT NULL,
	`nature` text DEFAULT 'a_trancher' NOT NULL,
	`facture_id` text,
	`document_id` text,
	`adresse_empreinte` text,
	`note` text,
	`operation_id` text,
	`operation_compte_id` text,
	`operation_date` text,
	`operation_montant_cents` integer,
	`operation_description` text
);
--> statement-breakpoint
CREATE TABLE `versement_taxes` (
	`id` text PRIMARY KEY NOT NULL,
	`compte_taxes_id` text NOT NULL,
	`date` text NOT NULL,
	`montant_cents` integer NOT NULL,
	`statut` text DEFAULT 'a_venir' NOT NULL,
	`operation_paiement_id` text,
	`operation_paiement_compte_id` text,
	`operation_paiement_date` text,
	`operation_paiement_montant_cents` integer,
	`operation_paiement_description` text
);
