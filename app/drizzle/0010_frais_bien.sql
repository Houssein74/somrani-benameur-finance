CREATE TABLE `frais_bien` (
	`id` text PRIMARY KEY NOT NULL,
	`bien_id` text NOT NULL,
	`nom` text NOT NULL,
	`montant_cents` integer,
	`periode` text DEFAULT 'an' NOT NULL,
	`motif` text,
	`ordre` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`bien_id`) REFERENCES `bien`(`id`) ON UPDATE no action ON DELETE no action
);
