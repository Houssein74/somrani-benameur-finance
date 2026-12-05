-- Dates tapées au clavier dans le mauvais ordre (« 60201-02-02 ») : la valeur ou le réglage est retiré, à entrer de nouveau.
DELETE FROM `evaluation` WHERE `date` NOT GLOB '[12][09][0-9][0-9]-[01][0-9]-[0-3][0-9]';--> statement-breakpoint
DELETE FROM `solde` WHERE `document_id` IS NULL AND `date` NOT GLOB '[12][09][0-9][0-9]-[01][0-9]-[0-3][0-9]';--> statement-breakpoint
UPDATE `dette` SET `debut` = NULL WHERE `debut` IS NOT NULL AND `debut` NOT GLOB '[12][09][0-9][0-9]-[01][0-9]-[0-3][0-9]';--> statement-breakpoint
UPDATE `dette` SET `fin_terme` = NULL WHERE `fin_terme` IS NOT NULL AND `fin_terme` NOT GLOB '[12][09][0-9][0-9]-[01][0-9]-[0-3][0-9]';
