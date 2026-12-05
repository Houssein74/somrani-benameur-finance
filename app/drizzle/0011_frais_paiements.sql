CREATE TABLE `frais_paiement` (
	`id` text PRIMARY KEY NOT NULL,
	`frais_id` text NOT NULL,
	`compte_id` text NOT NULL,
	`date` text NOT NULL,
	`montant_cents` integer NOT NULL,
	`description` text NOT NULL,
	`choix` text NOT NULL,
	FOREIGN KEY (`frais_id`) REFERENCES `frais_bien`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `frais_paiement_frais` ON `frais_paiement` (`frais_id`);