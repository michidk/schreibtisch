import { isImageNoteAnchor } from '../modules/documents/note-anchor';
import { copyFile, mkdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { AppError, stateFromBody, type Store } from './store';
import type { Collaboration } from './documents';
import {
  assets,
  documents,
  documentNotes,
  settings,
  tagAssignments,
} from './db/schema';
import { parseBody } from '../modules/documents/schema';
import { metadataSchema } from '../modules/metadata/schema';
import { referenceSchema } from '../modules/documents/schema';
import { styleKey } from '../modules/settings/writing-style';

export async function duplicateDocument(
  store: Store,
  sync: Collaboration,
  dataDir: string,
  id: string,
) {
  const original = store.getDocument(id);
  const snapshot = await sync.read(id, original.generation);
  const sourceAssets = store.db
    .select()
    .from(assets)
    .where(eq(assets.documentId, id))
    .all();
  const newId = crypto.randomUUID();
  const now = Date.now();
  const copies = sourceAssets.map((asset) => {
    const assetId = crypto.randomUUID();
    return {
      ...asset,
      id: assetId,
      documentId: newId,
      path: join(dataDir, 'assets', assetId),
      createdAt: now,
    };
  });
  const remap = (value: unknown): unknown => {
    let text = JSON.stringify(value);
    for (let index = 0; index < sourceAssets.length; index++) {
      text = text.replaceAll(
        `/api/assets/${sourceAssets[index]!.id}`,
        `/api/assets/${copies[index]!.id}`,
      );
    }
    return JSON.parse(text);
  };
  try {
    await mkdir(join(dataDir, 'assets'), { recursive: true });
    for (let index = 0; index < sourceAssets.length; index++)
      await copyFile(sourceAssets[index]!.path, copies[index]!.path);
    return store.db.transaction(() => {
      const current = store.getDocument(id);
      if (current.archived || current.generation !== original.generation)
        throw new AppError(
          409,
          'Document changed before it could be duplicated.',
        );
      store.db
        .insert(documents)
        .values({
          id: newId,
          projectId: original.projectId,
          title: `${original.title.slice(0, 293)} (copy)`,
          state: stateFromBody(parseBody(remap(snapshot.blocks))),
          instructions: original.instructions,
          metadata: metadataSchema.parse(remap(original.metadata)),
          references: z
            .array(referenceSchema.extend({ id: z.string() }))
            .parse(remap(original.references)),
          createdAt: now,
          updatedAt: now,
          savedAt: now,
        })
        .run();
      if (copies.length) store.db.insert(assets).values(copies).run();
      const noteIds = new Map(
        original.notes.map((note) => [note.id, crypto.randomUUID()]),
      );
      for (const note of original.notes)
        store.db
          .insert(documentNotes)
          .values({
            ...note,
            id: noteIds.get(note.id)!,
            documentId: newId,
            anchor:
              note.anchor &&
              isImageNoteAnchor(note.anchor) &&
              note.anchor.documentId === id &&
              note.anchor.generation === original.generation
                ? {
                    ...note.anchor,
                    id: noteIds.get(note.id)!,
                    documentId: newId,
                    generation: 1,
                  }
                : note.anchor,
            body: z.string().parse(remap(note.body)),
            revision: 1,
            createdAt: now,
            updatedAt: now,
          })
          .run();
      const imageIds = new Map(
        sourceAssets.map((asset, index) => [asset.id, copies[index]!.id]),
      );
      for (const assignment of store.db
        .select()
        .from(tagAssignments)
        .where(eq(tagAssignments.documentId, id))
        .all()) {
        if (assignment.kind === 'conversation') continue;
        const targetId =
          assignment.kind === 'document'
            ? newId
            : assignment.kind === 'note'
              ? noteIds.get(assignment.targetId)
              : assignment.kind === 'image'
                ? imageIds.get(assignment.targetId)
                : assignment.targetId;
        if (!targetId) continue;
        store.db
          .insert(tagAssignments)
          .values({
            ...assignment,
            id: crypto.randomUUID(),
            documentId: newId,
            targetId,
          })
          .run();
      }
      const style = store.db
        .select()
        .from(settings)
        .where(eq(settings.key, styleKey({ scope: 'document', id })))
        .get();
      if (style)
        store.db
          .insert(settings)
          .values({
            ...style,
            key: styleKey({ scope: 'document', id: newId }),
            revision: 1,
          })
          .run();
      store.checkpoint(newId, 'Duplicated');
      store.emit('documents', newId);
      return store.getDocument(newId);
    });
  } catch (error) {
    await Promise.allSettled(copies.map((asset) => unlink(asset.path)));
    throw error;
  }
}
