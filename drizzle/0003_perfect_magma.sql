CREATE TABLE `document_notes` (
	`id` text PRIMARY KEY NOT NULL,
	`documentId` text NOT NULL,
	`title` text NOT NULL,
	`body` text DEFAULT '' NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	FOREIGN KEY (`documentId`) REFERENCES `documents`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO document_notes (id, documentId, title, body, revision, createdAt, updatedAt)
SELECT 'legacy-note-' || id, id, strftime('%Y-%m-%d', createdAt / 1000, 'unixepoch'), notes, 1, createdAt, updatedAt
FROM documents WHERE length(trim(notes)) > 0;
--> statement-breakpoint
ALTER TABLE `documents` DROP COLUMN `notes`;