import {
  readDefaultDocumentTags,
  writeDefaultDocumentTags,
} from './tag-defaults';
import { defaultDocumentTagsSchema } from '../modules/tags/schema';
import { and, eq, isNull, or } from 'drizzle-orm';
import { z } from 'zod';
import {
  tags,
  documents,
  tagAssignments,
  projects,
  assets,
  conversations,
} from './db/schema';
import { AppError, type Store } from './store';
import {
  tagFieldsSchema,
  tagTargetSchema,
  type TagTarget,
  type TagSummary,
} from '../modules/tags/schema';

function scope(store: Store, projectId: string | null) {
  if (
    projectId &&
    !store.db.select().from(projects).where(eq(projects.id, projectId)).get()
  )
    throw new AppError(404, 'Project not found');
  return projectId ? eq(tags.projectId, projectId) : isNull(tags.projectId);
}
export function listTags(store: Store, projectId: string | null) {
  return store.db
    .select()
    .from(tags)
    .where(scope(store, projectId))
    .orderBy(tags.name)
    .all();
}
export function saveTag(
  store: Store,
  input: z.input<typeof tagFieldsSchema> & { projectId: string | null },
  existing?: { id: string; revision: number },
) {
  return store.db.transaction(() => {
    const fields = tagFieldsSchema.parse(input);
    const siblings = listTags(store, input.projectId);
    const old = existing
      ? store.db.select().from(tags).where(eq(tags.id, existing.id)).get()
      : undefined;
    if (existing && !old) throw new AppError(404, 'Tag not found');
    if (existing && old?.revision !== existing.revision)
      throw new AppError(
        409,
        'This tag changed elsewhere. Reload before saving.',
      );
    if (old && old.projectId !== input.projectId)
      throw new AppError(409, 'A tag cannot change scope');
    if (
      siblings.some(
        (tag) =>
          tag.id !== existing?.id &&
          tag.name.toLocaleLowerCase() === fields.name.toLocaleLowerCase(),
      )
    )
      throw new AppError(
        409,
        'A tag with this name already exists in this scope',
      );
    const tag = {
      ...fields,
      projectId: input.projectId,
      id: existing?.id ?? crypto.randomUUID(),
      revision: (old?.revision ?? 0) + 1,
    };
    if (old) store.db.update(tags).set(tag).where(eq(tags.id, old.id)).run();
    else store.db.insert(tags).values(tag).run();
    if (old) {
      for (const kind of old.allowedKinds.filter(
        (kind) => !fields.allowedKinds.includes(kind),
      ))
        store.db
          .delete(tagAssignments)
          .where(
            and(
              eq(tagAssignments.tagId, tag.id),
              eq(tagAssignments.kind, kind),
            ),
          )
          .run();
      if (!fields.allowedKinds.includes('document')) {
        const defaults = readDefaultDocumentTags(store.db);
        if (defaults.tagIds.includes(tag.id))
          writeDefaultDocumentTags(
            store.db,
            defaults.tagIds.filter((id) => id !== tag.id),
            defaults.revision + 1,
          );
      }
    }
    store.emit('tags', null);
    return tag;
  });
}
export function saveDefaultDocumentTags(
  store: Store,
  input: z.infer<typeof defaultDocumentTagsSchema>,
) {
  return store.db.transaction(() => {
    const parsed = defaultDocumentTagsSchema.parse(input);
    const current = readDefaultDocumentTags(store.db);
    if (current.revision !== parsed.revision)
      throw new AppError(
        409,
        'Default tags changed elsewhere. Reload before saving.',
      );
    const globals = new Set(
      listTags(store, null)
        .filter((tag) => tag.allowedKinds.includes('document'))
        .map((tag) => tag.id),
    );
    if (parsed.tagIds.some((id) => !globals.has(id)))
      throw new AppError(
        400,
        'Default tags must be global tags enabled for documents.',
      );
    const result = { tagIds: parsed.tagIds, revision: current.revision + 1 };
    writeDefaultDocumentTags(store.db, result.tagIds, result.revision);
    store.emit('tags', null);
    return result;
  });
}
export function deleteTag(store: Store, id: string, revision: number) {
  store.db.transaction(() => {
    const result = store.db
      .delete(tags)
      .where(and(eq(tags.id, id), eq(tags.revision, revision)))
      .returning({ id: tags.id })
      .get();
    if (!result)
      throw new AppError(
        409,
        'This tag changed or was deleted. Reload before deleting.',
      );
    const defaults = readDefaultDocumentTags(store.db);
    if (defaults.tagIds.includes(id))
      writeDefaultDocumentTags(
        store.db,
        defaults.tagIds.filter((tagId) => tagId !== id),
        defaults.revision + 1,
      );
    store.emit('tags', null);
  });
}
function targetExists(
  store: Store,
  documentId: string,
  target: TagTarget,
  document = store.getDocument(documentId),
) {
  switch (target.kind) {
    case 'document':
      return target.id === documentId;
    case 'note':
      return document.notes.some((note) => note.id === target.id);
    case 'reference':
      return document.references.some(
        (reference) => reference.id === target.id,
      );
    case 'metadata':
      return Object.hasOwn(document.metadata, target.id);
    case 'image':
      return !!store.db
        .select()
        .from(assets)
        .where(and(eq(assets.documentId, documentId), eq(assets.id, target.id)))
        .get();
    case 'conversation':
      return !!store.db
        .select()
        .from(conversations)
        .where(
          and(
            eq(conversations.documentId, documentId),
            eq(conversations.id, target.id),
          ),
        )
        .get();
  }
}
export function documentTags(store: Store, documentId: string) {
  const document = store.getDocument(documentId);
  const available = store.db
    .select()
    .from(tags)
    .where(or(isNull(tags.projectId), eq(tags.projectId, document.projectId)))
    .orderBy(tags.name)
    .all();
  const allowed = new Set(available.map((tag) => tag.id));
  const assignments = store.db
    .select()
    .from(tagAssignments)
    .where(eq(tagAssignments.documentId, documentId))
    .all()
    .filter(
      (row) =>
        allowed.has(row.tagId) &&
        targetExists(
          store,
          documentId,
          { kind: row.kind, id: row.targetId },
          document,
        ),
    )
    .map((row) => ({ kind: row.kind, id: row.targetId, tagId: row.tagId }));
  return { tags: available, assignments };
}
export function assignTag(
  store: Store,
  documentId: string,
  input: { target: TagTarget; tagId: string; applied: boolean },
) {
  return store.db.transaction(() => {
    const target = tagTargetSchema.parse(input.target);
    const document = store.getDocument(documentId);
    if (document.archived)
      throw new AppError(409, 'Restore this document before changing tags');
    if (!targetExists(store, documentId, target))
      throw new AppError(404, 'Tag target not found in this document');
    const tag = store.db
      .select()
      .from(tags)
      .where(eq(tags.id, input.tagId))
      .get();
    if (
      !tag ||
      (tag.projectId !== null && tag.projectId !== document.projectId)
    )
      throw new AppError(404, 'Tag is not available in this project');
    if (input.applied && !tag.allowedKinds.includes(target.kind))
      throw new AppError(400, 'This tag is not enabled for this type of item');
    const match = and(
      eq(tagAssignments.documentId, documentId),
      eq(tagAssignments.kind, target.kind),
      eq(tagAssignments.targetId, target.id),
      eq(tagAssignments.tagId, tag.id),
    );
    const existing = store.db.select().from(tagAssignments).where(match).get();
    if (input.applied && !existing)
      store.db
        .insert(tagAssignments)
        .values({
          id: crypto.randomUUID(),
          documentId,
          kind: target.kind,
          targetId: target.id,
          tagId: tag.id,
        })
        .run();
    if (!input.applied && existing)
      store.db.delete(tagAssignments).where(match).run();
    store.emit('tags', documentId);
    return { ok: true };
  });
}

export function documentTagSummaries(store: Store) {
  const rows = store.db
    .select({
      documentId: tagAssignments.documentId,
      id: tags.id,
      name: tags.name,
      color: tags.color,
    })
    .from(tagAssignments)
    .innerJoin(tags, eq(tags.id, tagAssignments.tagId))
    .innerJoin(documents, eq(documents.id, tagAssignments.documentId))
    .where(
      and(
        eq(tagAssignments.kind, 'document'),
        eq(tagAssignments.targetId, documents.id),
        or(isNull(tags.projectId), eq(tags.projectId, documents.projectId)),
      ),
    )
    .orderBy(tags.name, tags.id)
    .all();
  const result: Record<string, TagSummary[]> = {};
  for (const { documentId, ...tag } of rows)
    (result[documentId] ??= []).push(tag);
  return result;
}
