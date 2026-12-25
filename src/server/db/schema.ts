import { tagKinds, type TagKind } from '../../modules/tags/schema';
import type { NoteAnchor } from '../../modules/documents/note-anchor';
import type { Metadata } from '../../modules/metadata/schema';
import { sqliteTable, text, integer, blob } from 'drizzle-orm/sqlite-core';
import type { Value } from 'platejs';
export const projects = sqliteTable('projects', {
  archived: integer({ mode: 'boolean' }).notNull().default(false),
  revision: integer().notNull().default(1),
  id: text().primaryKey(),
  name: text().notNull(),
  instructions: text().notNull().default(''),
});
export const documents = sqliteTable('documents', {
  id: text().primaryKey(),
  projectId: text()
    .notNull()
    .references(() => projects.id),
  title: text().notNull().default('Untitled'),
  generation: integer().notNull().default(1),
  revision: integer().notNull().default(1),
  commitRevision: integer().notNull().default(0),
  state: blob({ mode: 'buffer' }).notNull(),
  instructions: text().notNull().default(''),
  metadata: text({ mode: 'json' }).$type<Metadata>().notNull().default({}),
  references: text({ mode: 'json' })
    .$type<
      {
        id: string;
        url: string;
        title: string;
        excerpt: string;
        notes?: string;
        description?: string;
        icon?: string;
      }[]
    >()
    .notNull()
    .default([]),
  archived: integer({ mode: 'boolean' }).notNull().default(false),
  createdAt: integer().notNull(),
  updatedAt: integer().notNull(),
  savedAt: integer().notNull(),
});
export const versions = sqliteTable('versions', {
  id: text().primaryKey(),
  documentId: text()
    .notNull()
    .references(() => documents.id),
  body: text({ mode: 'json' }).$type<Value>().notNull(),
  reason: text().notNull(),
  createdAt: integer().notNull(),
});
export const settings = sqliteTable('settings', {
  key: text().primaryKey(),
  value: text().notNull(),
  revision: integer().notNull().default(1),
});
export const conversations = sqliteTable('conversations', {
  id: text().primaryKey(),
  documentId: text()
    .notNull()
    .references(() => documents.id),
  title: text().notNull(),
  titleSource: text({ enum: ['pending', 'generated', 'manual'] })
    .notNull()
    .default('pending'),
  createdAt: integer().notNull(),
});
export const messages = sqliteTable('messages', {
  id: text().primaryKey(),
  conversationId: text()
    .notNull()
    .references(() => conversations.id),
  role: text({ enum: ['user', 'assistant', 'tool'] }).notNull(),
  content: text().notNull(),
  createdAt: integer().notNull(),
});
export const runs = sqliteTable('runs', {
  id: text().primaryKey(),
  conversationId: text()
    .notNull()
    .references(() => conversations.id),
  documentId: text()
    .notNull()
    .references(() => documents.id),
  generation: integer().notNull(),
  status: text({
    enum: [
      'queued',
      'running',
      'completed',
      'failed',
      'cancelled',
      'interrupted',
    ],
  }).notNull(),
  input: text().notNull(),
  output: text().notNull().default(''),
  error: text(),
  createdAt: integer().notNull(),
  updatedAt: integer().notNull(),
});
export const events = sqliteTable('events', {
  id: integer().primaryKey({ autoIncrement: true }),
  kind: text().notNull(),
  documentId: text(),
  payload: text().notNull(),
  createdAt: integer().notNull(),
});
export const assets = sqliteTable('assets', {
  id: text().primaryKey(),
  documentId: text()
    .notNull()
    .references(() => documents.id),
  name: text().notNull(),
  mime: text().notNull(),
  path: text().notNull(),
  createdAt: integer().notNull(),
});

export const documentNotes = sqliteTable('document_notes', {
  archived: integer({ mode: 'boolean' }).notNull().default(false),
  anchor: text({ mode: 'json' }).$type<NoteAnchor | null>(),
  id: text().primaryKey(),
  documentId: text()
    .notNull()
    .references(() => documents.id, { onDelete: 'cascade' }),
  title: text().notNull(),
  body: text().notNull().default(''),
  revision: integer().notNull().default(1),
  createdAt: integer().notNull(),
  updatedAt: integer().notNull(),
});

export const tags = sqliteTable('tags', {
  allowedKinds: text({ mode: 'json' })
    .$type<TagKind[]>()
    .notNull()
    .default([...tagKinds]),
  id: text().primaryKey(),
  projectId: text().references(() => projects.id, { onDelete: 'cascade' }),
  name: text().notNull(),
  description: text().notNull().default(''),
  color: text().notNull(),
  revision: integer().notNull().default(1),
});
export const tagAssignments = sqliteTable('tag_assignments', {
  id: text().primaryKey(),
  tagId: text()
    .notNull()
    .references(() => tags.id, { onDelete: 'cascade' }),
  documentId: text()
    .notNull()
    .references(() => documents.id, { onDelete: 'cascade' }),
  kind: text({
    enum: [
      'document',
      'note',
      'reference',
      'image',
      'metadata',
      'conversation',
    ],
  }).notNull(),
  targetId: text().notNull(),
});
