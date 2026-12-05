import { tagSummarySchema } from '../modules/tags/schema';
import { noteAnchorSchema } from '../modules/documents/note-anchor';
import { metadataSchema } from '../modules/metadata/schema';
import { z } from 'zod';
import { createSelectSchema } from 'drizzle-zod';
import {
  documentNotes,
  documents,
  projects,
  conversations,
  messages,
  runs,
} from '../server/db/schema';
import { referenceSchema } from '../modules/documents/schema';
export const savedReferenceSchema = referenceSchema.extend({ id: z.string() });
export type Reference = z.infer<typeof savedReferenceSchema>;
export const noteSchema = createSelectSchema(documentNotes, {
  anchor: noteAnchorSchema.nullable(),
});
export type Note = z.infer<typeof noteSchema>;
export const documentSchema = createSelectSchema(documents, {
  references: z.array(savedReferenceSchema),
  metadata: metadataSchema,
})
  .omit({ state: true })
  .extend({ notes: z.array(noteSchema) });
export const listDocumentSchema = documentSchema.pick({
  id: true,
  title: true,
  projectId: true,
  generation: true,
  updatedAt: true,
});
export const projectSchema = createSelectSchema(projects);
export const conversationSchema = createSelectSchema(conversations);
export const documentDetailSchema = documentSchema.extend({
  conversations: z.array(conversationSchema),
  assets: z.array(
    z.object({ id: z.string(), name: z.string(), mime: z.string() }),
  ),
});
export const projectIndexSchema = z.object({
  documentTags: z.record(z.string(), z.array(tagSummarySchema)),
  documents: z.array(listDocumentSchema),
  projects: z.array(
    projectSchema.extend({ documentCount: z.number().int().nonnegative() }),
  ),
  instructions: z.object({
    key: z.string(),
    value: z.string(),
    revision: z.number(),
  }),
  aiAvailable: z.boolean(),
  aiCapabilities: z.object({ completion: z.boolean(), editing: z.boolean() }),
});
export const chatSchema = z.object({
  conversation: conversationSchema,
  messages: z.array(createSelectSchema(messages)),
  runs: z.array(createSelectSchema(runs)),
});
export const versionsSchema = z.array(
  z.object({ id: z.string(), reason: z.string(), createdAt: z.number() }),
);
export const versionDetailSchema = z.object({
  id: z.string(),
  reason: z.string(),
  createdAt: z.number(),
  markdown: z.string(),
  previous: z
    .object({ id: z.string(), createdAt: z.number(), markdown: z.string() })
    .nullable(),
});
export type Document = z.infer<typeof documentDetailSchema>;
export type ProjectIndex = z.infer<typeof projectIndexSchema>;
export async function api<T>(
  url: string,
  schema: z.ZodType<T>,
  options: { method?: string; body?: unknown; signal?: AbortSignal } = {},
) {
  const response = await fetch(url, {
    method: options.method ?? 'GET',
    headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
  });
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    if ([502, 503, 504].includes(response.status))
      throw new Error(
        'The server is temporarily unavailable. Please try again in a moment.',
      );
    if (!response.ok)
      throw new Error(
        `Request failed (HTTP ${response.status}). Please try again.`,
      );
    throw new Error(
      'The server returned an unexpected response. Reload the app and try again.',
    );
  }
  if (!response.ok) {
    const error = z.object({ error: z.string() }).safeParse(data);
    throw new Error(
      error.success ? error.data.error : `Request failed (${response.status})`,
    );
  }
  return schema.parse(data);
}
export const okSchema = z.object({ ok: z.boolean() });
