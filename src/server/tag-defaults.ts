import { eq, isNull } from 'drizzle-orm';
import type { Store } from './store';
import { tags, settings } from './db/schema';
import { defaultDocumentTagsSchema } from '../modules/tags/schema';

const key = 'default-document-tags';
export function readDefaultDocumentTags(db: Store['db']) {
  const row = db.select().from(settings).where(eq(settings.key, key)).get();
  return defaultDocumentTagsSchema.parse({
    tagIds: row ? JSON.parse(row.value) : [],
    revision: row?.revision ?? 1,
  });
}
export function writeDefaultDocumentTags(
  db: Store['db'],
  tagIds: string[],
  revision: number,
) {
  db.insert(settings)
    .values({ key, value: JSON.stringify(tagIds), revision })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value: JSON.stringify(tagIds), revision },
    })
    .run();
}
export function initializeTagDefaults(db: Store['db']) {
  db.transaction(() => {
    if (db.select().from(settings).where(eq(settings.key, key)).get()) return;
    const existing = db.select().from(tags).where(isNull(tags.projectId)).all();
    const ensureTag = (tag: {
      name: string;
      description: string;
      color: string;
    }) => {
      const old = existing.find((old) => old.name.toLowerCase() === tag.name);
      if (old) return old.id;
      const id = crypto.randomUUID();
      db.insert(tags)
        .values({ ...tag, id, projectId: null })
        .run();
      return id;
    };
    const draftId = ensureTag({
      name: 'draft',
      description: 'Writing in progress',
      color: '#8b92df',
    });
    ensureTag({
      name: 'in-review',
      description: 'Ready for review',
      color: '#d29922',
    });
    ensureTag({
      name: 'published',
      description: 'Published writing',
      color: '#3fb950',
    });
    writeDefaultDocumentTags(db, [draftId], 1);
  });
}
