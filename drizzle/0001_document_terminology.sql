ALTER TABLE drafts RENAME TO documents;
--> statement-breakpoint
ALTER TABLE assets RENAME COLUMN draftId TO documentId;
--> statement-breakpoint
ALTER TABLE conversations RENAME COLUMN draftId TO documentId;
--> statement-breakpoint
ALTER TABLE events RENAME COLUMN draftId TO documentId;
--> statement-breakpoint
ALTER TABLE runs RENAME COLUMN draftId TO documentId;
--> statement-breakpoint
ALTER TABLE versions RENAME COLUMN draftId TO documentId;
