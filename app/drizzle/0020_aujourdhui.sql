CREATE TABLE `acces_membre` (
	`membre_id` text PRIMARY KEY NOT NULL,
	`vu_le` text NOT NULL,
	`appareil` text
);
--> statement-breakpoint
CREATE TABLE `appel_mcp` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`quand` text NOT NULL,
	`qui` text NOT NULL,
	`outil` text NOT NULL,
	`demande` text,
	`lignes` integer,
	`resultat` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `detection` (
	`id` text PRIMARY KEY NOT NULL,
	`detecteur` text NOT NULL,
	`cle` text NOT NULL,
	`genre` text NOT NULL,
	`titre` text NOT NULL,
	`gabarit` text NOT NULL,
	`texte` text,
	`empreinte_texte` text,
	`pourquoi` text NOT NULL,
	`donnees` text,
	`lien` text,
	`date` text,
	`impact_cents` integer DEFAULT 0 NOT NULL,
	`urgence` real DEFAULT 0 NOT NULL,
	`confiance` real DEFAULT 1 NOT NULL,
	`nouveaute` real DEFAULT 1 NOT NULL,
	`score` real DEFAULT 0 NOT NULL,
	`statut` text DEFAULT 'ouvert' NOT NULL,
	`premiere_le` text NOT NULL,
	`trouve_le` text NOT NULL,
	`vue_le` text,
	`nb_affichages` integer DEFAULT 0 NOT NULL,
	`montant_vu_cents` integer,
	`fait_le` text,
	`fait_par` text,
	`notifie_le` text
);
--> statement-breakpoint
CREATE INDEX `detection_statut` ON `detection` (`statut`,`score`);--> statement-breakpoint
CREATE TABLE `rappel` (
	`id` text PRIMARY KEY NOT NULL,
	`titre` text NOT NULL,
	`date` text NOT NULL,
	`montant_cents` integer,
	`note` text,
	`lien` text,
	`source` text DEFAULT 'vous' NOT NULL,
	`cree_par` text,
	`cree_le` text NOT NULL,
	`fait_le` text,
	`envoye_webhook` text
);
--> statement-breakpoint
CREATE TABLE `reglage_detecteur` (
	`detecteur` text PRIMARY KEY NOT NULL,
	`poids` real DEFAULT 1 NOT NULL,
	`multiplicateur_seuil` real DEFAULT 1 NOT NULL,
	`actif` integer DEFAULT true NOT NULL,
	`note` text
);
