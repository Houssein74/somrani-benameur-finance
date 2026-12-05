-- La maison et le logement loué sont un seul bien : le Duplex (part louée 1/3).
UPDATE `compte` SET `bien_id` = 'duplex' WHERE `bien_id` = 'maison' AND EXISTS (SELECT 1 FROM `bien` WHERE `id` = 'duplex');--> statement-breakpoint
UPDATE `operation` SET `bien_id` = 'duplex' WHERE `bien_id` = 'maison' AND EXISTS (SELECT 1 FROM `bien` WHERE `id` = 'duplex');--> statement-breakpoint
INSERT OR IGNORE INTO `evaluation` (`bien_id`, `date`, `valeur_cents`, `source`) SELECT 'duplex', `date`, `valeur_cents`, `source` FROM `evaluation` WHERE `bien_id` = 'maison' AND EXISTS (SELECT 1 FROM `bien` WHERE `id` = 'duplex');--> statement-breakpoint
DELETE FROM `evaluation` WHERE `bien_id` = 'maison' AND EXISTS (SELECT 1 FROM `bien` WHERE `id` = 'duplex');--> statement-breakpoint
UPDATE `bien` SET `nom` = 'Duplex' WHERE `id` = 'duplex' AND `nom` = 'Duplex (logement loué)';--> statement-breakpoint
DELETE FROM `bien` WHERE `id` = 'maison' AND EXISTS (SELECT 1 FROM `bien` WHERE `id` = 'duplex');
