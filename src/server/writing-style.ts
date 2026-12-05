import type { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import type { Store } from './store';
import { AppError } from './store';
import { projects, settings } from './db/schema';
import {
  styleContentSchema,
  styleKey,
  type StyleTarget,
} from '../modules/settings/writing-style';

export function readWritingStyle(store: Store, target: StyleTarget) {
  if (target.scope === 'document') store.getDocument(target.id);
  if (
    target.scope === 'project' &&
    !store.db.select().from(projects).where(eq(projects.id, target.id)).get()
  )
    throw new AppError(404, 'Project not found');
  const row = store.db
    .select()
    .from(settings)
    .where(eq(settings.key, styleKey(target)))
    .get();
  return row
    ? {
        ...styleContentSchema.parse(JSON.parse(row.value)),
        revision: row.revision,
      }
    : { specification: '', summary: '', revision: 1 };
}
export function saveWritingStyle(
  store: Store,
  target: StyleTarget,
  revision: number,
  content: z.infer<typeof styleContentSchema>,
) {
  return store.db.transaction(() => {
    const current = readWritingStyle(store, target);
    if (current.revision !== revision)
      throw new AppError(
        409,
        'Writing style changed elsewhere. Reload before saving.',
      );
    const key = styleKey(target);
    const value = JSON.stringify(styleContentSchema.parse(content));
    store.db
      .insert(settings)
      .values({ key, value, revision: revision + 1 })
      .onConflictDoUpdate({
        target: settings.key,
        set: { value, revision: revision + 1 },
        setWhere: and(eq(settings.key, key), eq(settings.revision, revision)),
      })
      .run();
    store.emit('projects', null);
    return { ...content, revision: revision + 1 };
  });
}
export function resolvedWritingStyle(
  store: Store,
  documentId: string,
  compact = false,
) {
  const document = store.getDocument(documentId);
  const targets: StyleTarget[] = [
    { scope: 'global' },
    { scope: 'project', id: document.projectId },
    { scope: 'document', id: documentId },
  ];
  const text = targets
    .flatMap((target) => {
      const profile = readWritingStyle(store, target);
      const content = compact ? profile.summary : profile.specification;
      return content.trim() ? [`${target.scope} style:\n${content}`] : [];
    })
    .join('\n\n');
  return text
    ? `Writing style: combine these scopes. Document preferences override project preferences, which override global preferences. Apply to generated document text, titles, prose metadata, and chat replies. Keep factual accuracy and the user's requested meaning.\n\n${text}`
    : '';
}
