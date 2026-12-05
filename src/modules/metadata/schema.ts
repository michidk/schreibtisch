import { z } from 'zod';

export const imageValueSchema = z.object({
  url: z
    .string()
    .regex(/^\/api\/assets\/[a-f0-9-]+$/, 'Choose an image from this document'),
  alt: z.string().max(2000).default(''),
  originalUrl: z
    .string()
    .regex(/^\/api\/assets\/[a-f0-9-]+$/)
    .optional(),
});
export const metadataValueSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), value: z.string().max(10000) }),
  z.object({ type: z.literal('date'), value: z.iso.date() }),
  z.object({ type: z.literal('number'), value: z.number().finite() }),
  z.object({ type: z.literal('image'), value: imageValueSchema }),
]);
export type MetadataValue = z.infer<typeof metadataValueSchema>;
export type Metadata = Record<string, MetadataValue>;
export type ImageValue = z.infer<typeof imageValueSchema>;
// Existing string values remain text fields without a destructive migration.
export const metadataSchema = z.record(
  z.string().trim().min(1).max(100),
  z.union([
    metadataValueSchema,
    z
      .string()
      .max(10000)
      .transform((value) => ({ type: 'text' as const, value })),
  ]),
);
