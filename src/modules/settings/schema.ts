import { z } from 'zod';
const modelName = z.string().trim().min(1).max(200);
export const aiSettingsSchema = z.object({
  chatModel: modelName,
  completionModel: modelName,
  imageModel: modelName,
});
export const revisionedTextSchema = z.object({
  value: z.string(),
  revision: z.number().int(),
});
export const globalSettingsSchema = z.object({
  instructions: revisionedTextSchema,
  ai: z.object({ value: aiSettingsSchema, revision: z.number().int() }),
  aiAvailable: z.boolean(),
});

export const footerItemsSchema = z.object({
  wpm: z.boolean(),
  words: z.boolean(),
  sentences: z.boolean(),
  paragraphs: z.boolean(),
  links: z.boolean(),
  characters: z.boolean(),
});
export const defaultFooterItems = {
  wpm: true,
  words: true,
  sentences: true,
  paragraphs: true,
  links: true,
  characters: false,
} satisfies z.infer<typeof footerItemsSchema>;
export const footerSettingsSchema = z.object({
  value: footerItemsSchema,
  revision: z.number().int().positive(),
});

/** Only the user's changes are stored; `null` removes a default shortcut. */
export const shortcutOverridesSchema = z
  .record(z.string().min(1).max(100), z.string().min(1).max(60).nullable())
  .refine((value) => Object.keys(value).length <= 300, 'Too many shortcuts');
export const shortcutSettingsSchema = z.object({
  value: shortcutOverridesSchema,
  revision: z.number().int().positive(),
});
export type ShortcutOverrides = z.infer<typeof shortcutOverridesSchema>;
