ALTER TABLE `marchand` ADD `classe_par` text;--> statement-breakpoint
-- Les habitudes déjà gardées viennent du classeur (reprise du rejeu).
UPDATE `marchand` SET `classe_par` = 'classeur' WHERE `categorie_defaut` IS NOT NULL;