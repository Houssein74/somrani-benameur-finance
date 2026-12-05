CREATE TABLE `abonnement` (
	`id` text PRIMARY KEY NOT NULL,
	`marchand_id` text NOT NULL,
	`statut` text DEFAULT 'actif' NOT NULL,
	`depuis` text NOT NULL,
	`note` text,
	`a_la_main` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`marchand_id`) REFERENCES `marchand`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `abonnement_marchand_id_unique` ON `abonnement` (`marchand_id`);