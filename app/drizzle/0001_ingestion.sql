CREATE TABLE `a_verifier` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`document_id` text,
	`operation_id` text,
	`titre` text NOT NULL,
	`detail` text,
	`donnees` text,
	`cree_le` text NOT NULL,
	`resolu_le` text,
	`resolution` text,
	`resolu_par` text,
	FOREIGN KEY (`document_id`) REFERENCES `document`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `document` (
	`id` text PRIMARY KEY NOT NULL,
	`sha256` text NOT NULL,
	`nom_original` text NOT NULL,
	`mime` text,
	`taille` integer NOT NULL,
	`genre` text NOT NULL,
	`chemin_archive` text NOT NULL,
	`pages` integer,
	`lecteur` text,
	`institution` text,
	`type_document` text,
	`date_releve` text,
	`periode_debut` text,
	`periode_fin` text,
	`statut` text DEFAULT 'recu' NOT NULL,
	`source` text DEFAULT 'depot' NOT NULL,
	`depose_par` text,
	`recu_le` text NOT NULL,
	`traite_le` text,
	`confiance` real,
	`raison` text,
	`lu` text,
	`controles` text,
	FOREIGN KEY (`depose_par`) REFERENCES `membre`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `document_sha256_unique` ON `document` (`sha256`);--> statement-breakpoint
CREATE INDEX `document_statut` ON `document` (`statut`);--> statement-breakpoint
CREATE TABLE `tache` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`type` text NOT NULL,
	`document_id` text,
	`etat` text DEFAULT 'attente' NOT NULL,
	`essais` integer DEFAULT 0 NOT NULL,
	`cree_le` text NOT NULL,
	`debut` text,
	`fin` text,
	`message` text,
	FOREIGN KEY (`document_id`) REFERENCES `document`(`id`) ON UPDATE no action ON DELETE no action
);
