import { initializeTagDefaults, readDefaultDocumentTags } from './tag-defaults';
import { resolvedProperties } from './metadata-definitions';
import {
  noteAnchorSchema,
  type NoteAnchor,
} from '../modules/documents/note-anchor';
import { styleKey } from '../modules/settings/writing-style';
import { metadataSchema } from '../modules/metadata/schema';
import { Database } from 'bun:sqlite';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { migrate } from 'drizzle-orm/bun-sqlite/migrator';
import { and, desc, eq, gt, inArray, ne, sql } from 'drizzle-orm';
import { dirname, resolve } from 'node:path';
import { mkdirSync } from 'node:fs';
import * as Y from 'yjs';
import { slateNodesToInsertDelta, yTextToSlateElement } from '@slate-yjs/core';
import {
  emptyDocument,
  withBlockIds,
  parseBody,
} from '../modules/documents/schema';
import * as tables from './db/schema';
import type { Value } from 'platejs';

export class AppError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export const stateFromBody = (body: Value) => {
  const doc = new Y.Doc();
  doc
    .get('content', Y.XmlText)
    .applyDelta(slateNodesToInsertDelta(withBlockIds(body)));
  const bytes = Buffer.from(Y.encodeStateAsUpdate(doc));
  doc.destroy();
  return bytes;
};
export type DocumentPatch = Partial<
  Pick<
    typeof tables.documents.$inferSelect,
    'title' | 'instructions' | 'metadata' | 'references' | 'projectId'
  >
>;
export function openStore(path: string) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const sqlite = new Database(path);
  sqlite.exec(
    'PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;',
  );
  const db = drizzle(sqlite, { schema: tables });
  migrate(db, { migrationsFolder: resolve('drizzle') });
  initializeTagDefaults(db);
  db.transaction(() => {
    const initialized = db
      .select()
      .from(tables.settings)
      .where(eq(tables.settings.key, 'starter-project-initialized'))
      .get();
    if (initialized) return;
    if (!db.select().from(tables.projects).limit(1).get())
      db.insert(tables.projects)
        .values({ id: 'default', name: 'My writing' })
        .run();
    else
      db.update(tables.projects)
        .set({
          name: 'My writing',
          revision: sql`${tables.projects.revision} + 1`,
        })
        .where(
          and(
            eq(tables.projects.id, 'default'),
            eq(tables.projects.name, 'General'),
          ),
        )
        .run();
    db.insert(tables.settings)
      .values({ key: 'starter-project-initialized', value: 'true' })
      .run();
  });
  db.insert(tables.settings)
    .values({ key: 'instructions', value: '' })
    .onConflictDoNothing()
    .run();
  const emit = (
    kind: string,
    documentId: string | null,
    payload: unknown = {},
  ) =>
    db
      .insert(tables.events)
      .values({
        kind,
        documentId,
        payload: JSON.stringify(payload),
        createdAt: Date.now(),
      })
      .run();
  const row = (id: string) => {
    const d = db
      .select()
      .from(tables.documents)
      .where(eq(tables.documents.id, id))
      .get();
    if (!d) throw new AppError(404, 'Document not found');
    const project = db
      .select({ archived: tables.projects.archived })
      .from(tables.projects)
      .where(eq(tables.projects.id, d.projectId))
      .get();
    return { ...d, archived: d.archived || !!project?.archived };
  };
  const activeProject = (projectId?: string) => {
    const project = db
      .select()
      .from(tables.projects)
      .where(
        projectId === undefined
          ? eq(tables.projects.archived, false)
          : eq(tables.projects.id, projectId),
      )
      .orderBy(sql`rowid`)
      .limit(1)
      .get();
    if (!project)
      throw new AppError(
        projectId ? 400 : 409,
        projectId
          ? 'Project not found'
          : 'Create or restore a project before adding a document.',
      );
    if (project.archived)
      throw new AppError(
        409,
        'Restore the project before adding or moving documents into it.',
      );
    return project;
  };
  const listNotes = (id: string) =>
    db
      .select()
      .from(tables.documentNotes)
      .where(eq(tables.documentNotes.documentId, id))
      .orderBy(desc(tables.documentNotes.createdAt), tables.documentNotes.id)
      .all();
  const getNote = (documentId: string, id: string) => {
    const note = db
      .select()
      .from(tables.documentNotes)
      .where(
        and(
          eq(tables.documentNotes.id, id),
          eq(tables.documentNotes.documentId, documentId),
        ),
      )
      .get();
    if (!note) throw new AppError(404, 'Note not found');
    return note;
  };
  const getDocument = (id: string) => {
    const { state, ...document } = row(id);
    return {
      ...document,
      metadata: metadataSchema.parse(document.metadata),
      notes: listNotes(id),
    };
  };
  const readBody = (id: string): Value => {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, row(id).state);
    const body = parseBody(
      yTextToSlateElement(doc.get('content', Y.XmlText)).children,
    );
    doc.destroy();
    return body;
  };
  const checkpoint = (id: string, reason: string) => {
    const body = readBody(id);
    const last = db
      .select()
      .from(tables.versions)
      .where(eq(tables.versions.documentId, id))
      .orderBy(desc(tables.versions.createdAt), desc(sql`rowid`))
      .get();
    if (last && JSON.stringify(last.body) === JSON.stringify(body))
      return last.id;
    const versionId = crypto.randomUUID();
    db.insert(tables.versions)
      .values({
        id: versionId,
        documentId: id,
        body,
        reason,
        createdAt: Date.now(),
      })
      .run();
    emit('versions', id);
    return versionId;
  };
  return {
    db,
    sqlite,
    emit,
    row,
    getDocument,
    readBody,
    checkpoint,
    close: () => sqlite.close(),
    createNote: (
      documentId: string,
      input: {
        id: string;
        title: string;
        body: string;
        anchor?: NoteAnchor | null;
      },
    ) =>
      db.transaction(() => {
        if (row(documentId).archived)
          throw new AppError(409, 'Document is archived');
        const existing = db
          .select()
          .from(tables.documentNotes)
          .where(eq(tables.documentNotes.id, input.id))
          .get();
        if (existing) {
          if (existing.documentId !== documentId)
            throw new AppError(409, 'Note ID already exists');
          return existing;
        }
        const anchor = input.anchor
          ? noteAnchorSchema.parse(input.anchor)
          : null;
        if (
          anchor &&
          (anchor.documentId !== documentId ||
            anchor.generation !== row(documentId).generation)
        )
          throw new AppError(
            409,
            'The selected passage belongs to a different document version',
          );
        const now = Date.now();
        const note = {
          ...input,
          archived: false,
          anchor,
          title: input.title.trim() || new Date(now).toISOString().slice(0, 10),
          documentId,
          revision: 1,
          createdAt: now,
          updatedAt: now,
        };
        db.insert(tables.documentNotes).values(note).run();
        emit('notes', documentId);
        return note;
      }),
    updateNote: (
      documentId: string,
      id: string,
      revision: number,
      patch: { title: string; body: string; anchor?: NoteAnchor | null },
    ) =>
      db.transaction(() => {
        if (row(documentId).archived)
          throw new AppError(409, 'Document is archived');
        const note = getNote(documentId, id);
        if (note.revision !== revision)
          throw new AppError(
            409,
            'This note changed elsewhere. Your text is preserved.',
          );
        if (patch.anchor) {
          const anchor = noteAnchorSchema.parse(patch.anchor);
          if (
            anchor.documentId !== documentId ||
            anchor.generation !== row(documentId).generation
          )
            throw new AppError(
              409,
              'The selected passage belongs to a different document version',
            );
        }
        db.update(tables.documentNotes)
          .set({
            ...patch,
            title:
              patch.title.trim() ||
              new Date(note.createdAt).toISOString().slice(0, 10),
            revision: revision + 1,
            updatedAt: Date.now(),
          })
          .where(eq(tables.documentNotes.id, id))
          .run();
        emit('notes', documentId);
        return getNote(documentId, id);
      }),
    archiveNote: (
      documentId: string,
      id: string,
      revision: number,
      archived: boolean,
    ) =>
      db.transaction(() => {
        if (row(documentId).archived)
          throw new AppError(409, 'Document is archived');
        const note = getNote(documentId, id);
        if (note.revision !== revision)
          throw new AppError(
            409,
            'This note changed elsewhere. Reload before archiving.',
          );
        db.update(tables.documentNotes)
          .set({ archived, revision: revision + 1, updatedAt: Date.now() })
          .where(eq(tables.documentNotes.id, id))
          .run();
        emit('notes', documentId);
        return getNote(documentId, id);
      }),
    deleteNote: (documentId: string, id: string, revision: number) =>
      db.transaction(() => {
        if (row(documentId).archived)
          throw new AppError(409, 'Document is archived');
        if (getNote(documentId, id).revision !== revision)
          throw new AppError(
            409,
            'This note changed elsewhere. Reload before deleting.',
          );
        db.delete(tables.documentNotes)
          .where(eq(tables.documentNotes.id, id))
          .run();
        db.delete(tables.tagAssignments)
          .where(
            and(
              eq(tables.tagAssignments.documentId, documentId),
              eq(tables.tagAssignments.kind, 'note'),
              eq(tables.tagAssignments.targetId, id),
            ),
          )
          .run();
        emit('notes', documentId);
      }),
    listDocuments: (archived = false) =>
      db
        .select({
          id: tables.documents.id,
          title: tables.documents.title,
          projectId: tables.documents.projectId,
          generation: tables.documents.generation,
          updatedAt: tables.documents.updatedAt,
        })
        .from(tables.documents)
        .where(
          and(
            eq(tables.documents.archived, archived),
            inArray(
              tables.documents.projectId,
              db
                .select({ id: tables.projects.id })
                .from(tables.projects)
                .where(eq(tables.projects.archived, false)),
            ),
          ),
        )
        .orderBy(desc(tables.documents.updatedAt))
        .all(),
    createDocument: (title = 'Untitled', requestedProjectId?: string) =>
      db.transaction(() => {
        const projectId = activeProject(requestedProjectId).id;
        const id = crypto.randomUUID(),
          now = Date.now();
        db.insert(tables.documents)
          .values({
            id,
            title,
            projectId,
            state: stateFromBody(emptyDocument()),
            createdAt: now,
            updatedAt: now,
            savedAt: now,
          })
          .run();
        for (const tagId of readDefaultDocumentTags(db).tagIds) {
          db.insert(tables.tagAssignments)
            .values({
              id: crypto.randomUUID(),
              documentId: id,
              targetId: id,
              kind: 'document',
              tagId,
            })
            .run();
        }
        checkpoint(id, 'Created');
        emit('documents', id);
        return getDocument(id);
      }),
    updateDocument: (id: string, revision: number, patch: DocumentPatch) =>
      db.transaction(() => {
        const current = row(id);
        if (current.archived) throw new AppError(409, 'Document is archived');
        if (patch.projectId) activeProject(patch.projectId);
        if (current.revision !== revision)
          throw new AppError(
            409,
            'This document changed. Reload before saving.',
          );
        if (patch.metadata) {
          patch = { ...patch, metadata: metadataSchema.parse(patch.metadata) };
          const definitions = resolvedProperties(
            db,
            patch.projectId ?? current.projectId,
          );
          const previousMetadata = metadataSchema.parse(current.metadata);
          for (const key of Object.keys(patch.metadata!)) {
            if (
              !definitions.some((definition) => definition.key === key) &&
              !Object.hasOwn(previousMetadata, key)
            )
              throw new AppError(
                400,
                `Define “${key}” in global or project settings first.`,
              );
          }
          for (const definition of definitions) {
            const value = patch.metadata![definition.key];
            if (value && value.type !== definition.type)
              throw new AppError(
                400,
                `“${definition.key}” must be ${definition.type}.`,
              );
          }
          for (const field of Object.values(patch.metadata!)) {
            if (field.type !== 'image') continue;
            for (const url of [field.value.url, field.value.originalUrl].filter(
              (url): url is string => !!url,
            )) {
              const asset = db
                .select()
                .from(tables.assets)
                .where(eq(tables.assets.id, url.split('/').at(-1)!))
                .get();
              if (!asset || asset.documentId !== id)
                throw new AppError(
                  400,
                  'Choose an image belonging to this document',
                );
            }
          }
        }
        const assignments = db
          .select()
          .from(tables.tagAssignments)
          .where(eq(tables.tagAssignments.documentId, id))
          .all();
        const allowedTagIds =
          patch.projectId && patch.projectId !== current.projectId
            ? new Set(
                db
                  .select()
                  .from(tables.tags)
                  .all()
                  .filter(
                    (tag) =>
                      tag.projectId === null ||
                      tag.projectId === patch.projectId,
                  )
                  .map((tag) => tag.id),
              )
            : null;
        for (const assignment of assignments) {
          const removed =
            (allowedTagIds && !allowedTagIds.has(assignment.tagId)) ||
            (assignment.kind === 'metadata' &&
              patch.metadata &&
              !Object.hasOwn(patch.metadata, assignment.targetId)) ||
            (assignment.kind === 'reference' &&
              patch.references &&
              !patch.references.some(
                (reference) => reference.id === assignment.targetId,
              ));
          if (removed)
            db.delete(tables.tagAssignments)
              .where(eq(tables.tagAssignments.id, assignment.id))
              .run();
        }
        db.update(tables.documents)
          .set({ ...patch, revision: revision + 1, updatedAt: Date.now() })
          .where(eq(tables.documents.id, id))
          .run();
        emit('documents', id);
        return getDocument(id);
      }),
    archive: (id: string) =>
      db.transaction(() => {
        checkpoint(id, 'Before archiving');
        db.update(tables.runs)
          .set({ status: 'cancelled', updatedAt: Date.now() })
          .where(
            and(
              eq(tables.runs.documentId, id),
              eq(tables.runs.status, 'queued'),
            ),
          )
          .run();
        db.update(tables.documents)
          .set({ archived: true, revision: row(id).revision + 1 })
          .where(eq(tables.documents.id, id))
          .run();
        emit('documents', id);
      }),
    unarchive: (id: string) =>
      db.transaction(() => {
        const d = row(id);
        activeProject(d.projectId);
        if (!d.archived) throw new AppError(409, 'Document is already active');
        db.update(tables.documents)
          .set({
            archived: false,
            generation: d.generation + 1,
            revision: d.revision + 1,
            updatedAt: Date.now(),
          })
          .where(eq(tables.documents.id, id))
          .run();
        emit('documents', id);
        return getDocument(id);
      }),
    deleteDocument: (id: string) =>
      db.transaction(() => {
        if (!row(id).archived)
          throw new AppError(409, 'Archive the document before deleting it');
        const chatIds = db
          .select({ id: tables.conversations.id })
          .from(tables.conversations)
          .where(eq(tables.conversations.documentId, id))
          .all()
          .map((c) => c.id);
        const files = db
          .select({ path: tables.assets.path })
          .from(tables.assets)
          .where(eq(tables.assets.documentId, id))
          .all();
        if (chatIds.length)
          db.delete(tables.messages)
            .where(inArray(tables.messages.conversationId, chatIds))
            .run();
        db.delete(tables.runs).where(eq(tables.runs.documentId, id)).run();
        db.delete(tables.conversations)
          .where(eq(tables.conversations.documentId, id))
          .run();
        db.delete(tables.versions)
          .where(eq(tables.versions.documentId, id))
          .run();
        db.delete(tables.assets).where(eq(tables.assets.documentId, id)).run();
        db.delete(tables.events).where(eq(tables.events.documentId, id)).run();
        db.delete(tables.settings)
          .where(
            inArray(tables.settings.key, [
              styleKey({ scope: 'document', id }),
              `document-knowledge:${id}`,
            ]),
          )
          .run();
        db.delete(tables.documents).where(eq(tables.documents.id, id)).run();
        emit('documents', null);
        return files;
      }),
    listVersions: (id: string) =>
      db
        .select({
          id: tables.versions.id,
          reason: tables.versions.reason,
          createdAt: tables.versions.createdAt,
        })
        .from(tables.versions)
        .where(eq(tables.versions.documentId, id))
        .orderBy(desc(tables.versions.createdAt), desc(sql`rowid`))
        .all(),
    restore: (
      id: string,
      versionId: string,
      generation: number,
      preserveRunId?: string,
    ) =>
      db.transaction(() => {
        const d = row(id);
        if (d.generation !== generation)
          throw new AppError(409, 'Document generation changed');
        if (
          preserveRunId &&
          !db
            .select()
            .from(tables.runs)
            .where(
              and(
                eq(tables.runs.id, preserveRunId),
                eq(tables.runs.documentId, id),
                eq(tables.runs.generation, generation),
                eq(tables.runs.status, 'running'),
              ),
            )
            .get()
        )
          throw new AppError(409, 'Restoring run is no longer active');
        const v = db
          .select()
          .from(tables.versions)
          .where(
            and(
              eq(tables.versions.id, versionId),
              eq(tables.versions.documentId, id),
            ),
          )
          .get();
        if (!v) throw new AppError(404, 'Version not found');
        checkpoint(id, 'Before restore');
        db.update(tables.documents)
          .set({
            generation: generation + 1,
            state: stateFromBody(v.body),
            revision: d.revision + 1,
            commitRevision: d.commitRevision + 1,
            updatedAt: Date.now(),
            savedAt: Date.now(),
          })
          .where(eq(tables.documents.id, id))
          .run();
        db.update(tables.runs)
          .set({
            status: 'interrupted',
            error: 'Document restored',
            updatedAt: Date.now(),
          })
          .where(
            and(
              eq(tables.runs.documentId, id),
              eq(tables.runs.status, 'running'),
              preserveRunId ? ne(tables.runs.id, preserveRunId) : undefined,
            ),
          )
          .run();
        if (preserveRunId)
          db.update(tables.runs)
            .set({ generation: generation + 1, updatedAt: Date.now() })
            .where(eq(tables.runs.id, preserveRunId))
            .run();
        emit('documents', id, { restored: true });
        return getDocument(id);
      }),
    eventsAfter: (cursor: number) =>
      db
        .select()
        .from(tables.events)
        .where(gt(tables.events.id, cursor))
        .orderBy(tables.events.id)
        .limit(200)
        .all(),
    latestEvent: () =>
      db
        .select()
        .from(tables.events)
        .orderBy(desc(tables.events.id))
        .limit(1)
        .get()?.id ?? 0,
  };
}
export type Store = ReturnType<typeof openStore>;
