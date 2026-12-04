CREATE TABLE `bien` (
	`id` text PRIMARY KEY NOT NULL,
	`nom` text NOT NULL,
	`pro_rata_locatif` integer DEFAULT 0 NOT NULL,
	`usage_locatif_pct` integer DEFAULT 0 NOT NULL,
	`cout_fiscal` integer,
	`actif` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE `categorie` (
	`id` text PRIMARY KEY NOT NULL,
	`nom` text NOT NULL,
	`groupe` text NOT NULL,
	`nature` text NOT NULL,
	`description` text,
	`ordre` integer DEFAULT 0 NOT NULL,
	`actif` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE `compte` (
	`id` text PRIMARY KEY NOT NULL,
	`institution` text NOT NULL,
	`nom` text NOT NULL,
	`type` text NOT NULL,
	`titulaire` text,
	`derniers_4` text,
	`devise` text DEFAULT 'CAD' NOT NULL,
	`bien_id` text,
	`jour_cycle` integer,
	`releve_attendu` integer DEFAULT true NOT NULL,
	`actif` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`titulaire`) REFERENCES `membre`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`bien_id`) REFERENCES `bien`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `dette` (
	`compte_id` text PRIMARY KEY NOT NULL,
	`taux` real,
	`type_taux` text,
	`paiement_cents` integer,
	`frequence` text,
	`fin_terme` text,
	`fin_amortissement` text,
	`limite_cents` integer,
	FOREIGN KEY (`compte_id`) REFERENCES `compte`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `etiquette` (
	`id` text PRIMARY KEY NOT NULL,
	`nom` text NOT NULL,
	`fiscale` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `evaluation` (
	`bien_id` text NOT NULL,
	`date` text NOT NULL,
	`valeur_cents` integer NOT NULL,
	`source` text NOT NULL,
	PRIMARY KEY(`bien_id`, `date`),
	FOREIGN KEY (`bien_id`) REFERENCES `bien`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `journal` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`quand` text NOT NULL,
	`qui` text NOT NULL,
	`action` text NOT NULL,
	`entite` text NOT NULL,
	`entite_id` text NOT NULL,
	`avant` text,
	`apres` text,
	`resume` text NOT NULL,
	`annule_par` integer
);
--> statement-breakpoint
CREATE INDEX `journal_entite` ON `journal` (`entite`,`entite_id`);--> statement-breakpoint
CREATE TABLE `marchand` (
	`id` text PRIMARY KEY NOT NULL,
	`nom` text NOT NULL,
	`cle_normalisee` text NOT NULL,
	`categorie_defaut` text,
	FOREIGN KEY (`categorie_defaut`) REFERENCES `categorie`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `marchand_cle_normalisee_unique` ON `marchand` (`cle_normalisee`);--> statement-breakpoint
CREATE TABLE `membre` (
	`id` text PRIMARY KEY NOT NULL,
	`nom` text NOT NULL,
	`theme` text DEFAULT 'auto' NOT NULL,
	`actif` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `operation` (
	`id` text PRIMARY KEY NOT NULL,
	`compte_id` text NOT NULL,
	`document_id` text,
	`rang` integer,
	`date_operation` text NOT NULL,
	`date_inscription` text,
	`montant_cents` integer NOT NULL,
	`devise_origine` text,
	`montant_origine_cents` integer,
	`description_masquee` text NOT NULL,
	`marchand_id` text,
	`categorie_id` text,
	`nature` text,
	`bien_id` text,
	`carte_4` text,
	`statut` text DEFAULT 'actif' NOT NULL,
	`priorite_source` integer DEFAULT 0 NOT NULL,
	`empreinte` text,
	`confiance` real,
	`regle_id` text,
	`groupe_transfert` text,
	`parent_id` text,
	`note` text,
	`depose_par` text,
	FOREIGN KEY (`compte_id`) REFERENCES `compte`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`marchand_id`) REFERENCES `marchand`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`categorie_id`) REFERENCES `categorie`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`bien_id`) REFERENCES `bien`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`depose_par`) REFERENCES `membre`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `operation_date` ON `operation` (`date_operation`);--> statement-breakpoint
CREATE INDEX `operation_compte` ON `operation` (`compte_id`);--> statement-breakpoint
CREATE TABLE `operation_etiquette` (
	`operation_id` text NOT NULL,
	`etiquette_id` text NOT NULL,
	PRIMARY KEY(`operation_id`, `etiquette_id`),
	FOREIGN KEY (`operation_id`) REFERENCES `operation`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`etiquette_id`) REFERENCES `etiquette`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `parametre` (
	`cle` text PRIMARY KEY NOT NULL,
	`valeur` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `regle` (
	`id` text PRIMARY KEY NOT NULL,
	`condition` text NOT NULL,
	`action` text NOT NULL,
	`priorite` integer DEFAULT 100 NOT NULL,
	`origine` text DEFAULT 'vous' NOT NULL,
	`nb_appliquee` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE `scenario` (
	`id` text PRIMARY KEY NOT NULL,
	`nom` text NOT NULL,
	`leviers` text NOT NULL,
	`hypotheses` text NOT NULL,
	`version_moteur` text NOT NULL,
	`resultats` text,
	`cree_par` text,
	`cree_le` text NOT NULL,
	`epingle` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`cree_par`) REFERENCES `membre`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `solde` (
	`compte_id` text NOT NULL,
	`date` text NOT NULL,
	`solde_cents` integer NOT NULL,
	`document_id` text,
	PRIMARY KEY(`compte_id`, `date`),
	FOREIGN KEY (`compte_id`) REFERENCES `compte`(`id`) ON UPDATE no action ON DELETE no action
);
