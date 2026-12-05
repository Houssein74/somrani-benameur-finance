CREATE TABLE `budget` (
	`categorie_id` text PRIMARY KEY NOT NULL,
	`periode` text NOT NULL,
	`montant_cents` integer NOT NULL,
	`depuis` text NOT NULL,
	FOREIGN KEY (`categorie_id`) REFERENCES `categorie`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
-- Les parts d'un paiement de prêt portent le bien du prêt : capital et intérêts exacts (par le groupe du transfert),
UPDATE `operation` SET `bien_id` = (SELECT c.`bien_id` FROM `operation` o2 JOIN `compte` c ON c.`id` = o2.`compte_id` WHERE o2.`groupe_transfert` = `operation`.`groupe_transfert` AND o2.`id` <> `operation`.`id` AND c.`type` IN ('hypotheque', 'pret')) WHERE `regle_id` = 'ventilation' AND `bien_id` IS NULL AND `groupe_transfert` IS NOT NULL;
--> statement-breakpoint
UPDATE `operation` SET `bien_id` = (SELECT o2.`bien_id` FROM `operation` o2 WHERE o2.`parent_id` = `operation`.`parent_id` AND o2.`id` <> `operation`.`id` AND o2.`bien_id` IS NOT NULL LIMIT 1) WHERE `regle_id` = 'ventilation' AND `bien_id` IS NULL;
--> statement-breakpoint
-- puis estimés (par le nom du prêt au bout de la description).
UPDATE `operation` SET `bien_id` = (SELECT c.`bien_id` FROM `compte` c WHERE c.`type` IN ('hypotheque', 'pret') AND (`operation`.`description_masquee` LIKE '%estimé, ' || c.`nom` || ')' OR `operation`.`description_masquee` LIKE '%estimés, ' || c.`nom` || ')') LIMIT 1) WHERE `regle_id` = 'estimation' AND `bien_id` IS NULL;
