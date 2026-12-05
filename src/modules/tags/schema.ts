import { z } from 'zod';

export const tagKinds = [
  'document',
  'note',
  'reference',
  'image',
  'metadata',
  'conversation',
] as const;
export const tagKindSchema = z.enum(tagKinds);
export type TagKind = z.infer<typeof tagKindSchema>;
export const tagKindLabels: Record<TagKind, string> = {
  document: 'Documents',
  note: 'Notes',
  reference: 'References',
  image: 'Images',
  metadata: 'Metadata properties',
  conversation: 'Chats',
};

export const tagFieldsSchema = z.object({
  allowedKinds: z
    .array(tagKindSchema)
    .min(1, 'Choose at least one use for this tag')
    .max(tagKinds.length)
    .default([...tagKinds])
    .transform((kinds) => [...new Set(kinds)]),
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(500).default(''),
  color: z
    .string()
    .regex(/^#[0-9a-f]{6}$/i, 'Use a six-digit hex color')
    .transform((value) => value.toLowerCase()),
});
export const tagSchema = tagFieldsSchema.extend({
  id: z.uuid(),
  projectId: z.string().nullable(),
  revision: z.number().int().positive(),
});
export const tagSummarySchema = tagSchema.pick({
  id: true,
  name: true,
  color: true,
});
export type TagSummary = z.infer<typeof tagSummarySchema>;
export type Tag = z.infer<typeof tagSchema>;
export const tagTargetSchema = z.object({
  kind: tagKindSchema,
  id: z.string().min(1).max(2000),
});
export type TagTarget = z.infer<typeof tagTargetSchema>;
export const tagAssignmentSchema = tagTargetSchema.extend({ tagId: z.uuid() });
export const documentTagsSchema = z.object({
  tags: z.array(tagSchema),
  assignments: z.array(tagAssignmentSchema),
});
export const tagListSchema = z.array(tagSchema);

export const defaultDocumentTagsSchema = z.object({
  tagIds: z
    .array(z.uuid())
    .max(100)
    .transform((ids) => [...new Set(ids)]),
  revision: z.number().int().positive(),
});
