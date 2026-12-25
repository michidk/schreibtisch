ALTER TABLE `conversations` ADD `titleSource` text DEFAULT 'pending' NOT NULL;
--> statement-breakpoint
UPDATE `conversations` SET `titleSource` = 'manual'
WHERE `title` != ('Chat ' || CAST(CAST(substr(`title`, 6) AS INTEGER) AS TEXT));
