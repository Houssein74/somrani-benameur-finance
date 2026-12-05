CREATE TABLE `appel_ia` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`quand` text NOT NULL,
	`document_id` text,
	`modele` text NOT NULL,
	`entree` integer NOT NULL,
	`sortie` integer NOT NULL,
	`cout_micro` integer NOT NULL,
	`resultat` text NOT NULL,
	FOREIGN KEY (`document_id`) REFERENCES `document`(`id`) ON UPDATE no action ON DELETE no action
);
