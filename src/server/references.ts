import { z } from 'zod';
import type { Store } from './store';
import { AppError } from './store';
import { referenceSchema } from '../modules/documents/schema';
import { fetchPageMetadata } from './network';

export const addReferenceSchema = referenceSchema.pick({
  url: true,
  title: true,
  notes: true,
  excerpt: true,
});
export async function addReference(
  store: Store,
  documentId: string,
  input: z.infer<typeof addReferenceSchema>,
  assertCurrent: () => void = () => {},
) {
  const existing = store
    .getDocument(documentId)
    .references.find((reference) => reference.url === input.url);
  if (existing) return existing;
  let details = {
    title: new URL(input.url).hostname,
    description: '',
    icon: '',
  };
  let metadataAvailable = true;
  try {
    details = await fetchPageMetadata(input.url);
  } catch {
    metadataAvailable = false;
  }
  assertCurrent();
  const document = store.getDocument(documentId);
  const duplicate = document.references.find(
    (reference) => reference.url === input.url,
  );
  if (duplicate) return duplicate;
  if (document.references.length >= 100)
    throw new AppError(400, 'A document can have at most 100 references');
  const reference = {
    id: crypto.randomUUID(),
    ...input,
    ...details,
    title: input.title.trim() || details.title,
    metadataAvailable,
  };
  store.updateDocument(documentId, document.revision, {
    references: [...document.references, reference],
  });
  return reference;
}
