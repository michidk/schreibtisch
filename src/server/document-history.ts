import { and, eq, lt, or, desc, sql } from 'drizzle-orm';
import { AppError, type Store } from './store';
import { versions } from './db/schema';
import {
  createDocumentEditor,
  parseBody,
  toMarkdown,
} from '../modules/documents/schema';

export function readVersion(
  store: Store,
  documentId: string,
  versionId: string,
) {
  store.getDocument(documentId);
  const version = store.db
    .select({
      id: versions.id,
      reason: versions.reason,
      createdAt: versions.createdAt,
      body: versions.body,
      sequence: sql<number>`rowid`,
    })
    .from(versions)
    .where(and(eq(versions.documentId, documentId), eq(versions.id, versionId)))
    .get();
  if (!version) throw new AppError(404, 'Version not found');
  const previous = store.db
    .select()
    .from(versions)
    .where(
      and(
        eq(versions.documentId, documentId),
        or(
          lt(versions.createdAt, version.createdAt),
          and(
            eq(versions.createdAt, version.createdAt),
            sql`rowid < ${version.sequence}`,
          ),
        ),
      ),
    )
    .orderBy(desc(versions.createdAt), desc(sql`rowid`))
    .get();
  const markdown = (body: unknown) => {
    const text = toMarkdown(createDocumentEditor(parseBody(body)));
    return text.replaceAll('\u200b', '').trim() ? text : '';
  };
  return {
    id: version.id,
    reason: version.reason,
    createdAt: version.createdAt,
    markdown: markdown(version.body),
    previous: previous
      ? {
          id: previous.id,
          createdAt: previous.createdAt,
          markdown: markdown(previous.body),
        }
      : null,
  };
}

export function readVersionBody(
  store: Store,
  documentId: string,
  versionId: string,
) {
  store.getDocument(documentId);
  const version = store.db
    .select()
    .from(versions)
    .where(and(eq(versions.documentId, documentId), eq(versions.id, versionId)))
    .get();
  if (!version) throw new AppError(404, 'Version not found');
  return { body: parseBody(version.body), createdAt: version.createdAt };
}
