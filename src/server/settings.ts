import { eq } from 'drizzle-orm';
import type { Store } from './store';
import { projects, settings } from './db/schema';
import {
  defaultFooterItems,
  footerItemsSchema,
  footerSettingsSchema,
  shortcutOverridesSchema,
  shortcutSettingsSchema,
} from '../modules/settings/schema';
import type { z } from 'zod';
import { aiSettingsSchema } from '../modules/settings/schema';
import { AppError } from './store';

export function defaultAISettings() {
  const chatModel = process.env.AI_CHAT_MODEL ?? 'gpt-6.1-sol';
  return {
    chatModel,
    completionModel:
      process.env.AI_COMPLETION_MODEL ??
      'no-think/cc/claude-haiku-4-5-20251001',
    imageModel: process.env.AI_IMAGE_MODEL ?? 'codex/gpt-image-2',
  };
}
export function readAISettings(store: Store) {
  const row = store.db
    .select()
    .from(settings)
    .where(eq(settings.key, 'ai'))
    .get();
  return {
    value: row
      ? aiSettingsSchema.parse(JSON.parse(row.value))
      : defaultAISettings(),
    revision: row?.revision ?? 1,
  };
}
export function mergeWritingInstructions(input: {
  global: string;
  project: string;
  document: string;
}) {
  const scopes = [
    ['Global writing guidance', input.global],
    ['Project writing guidance', input.project],
    ['Document writing guidance', input.document],
  ];
  const content = scopes
    .filter(([, text]) => text.trim())
    .map(([label, text]) => `${label}:\n${text}`)
    .join('\n\n');
  return content
    ? `Combine the following writing guidance. Global guidance is the baseline. For conflicting writing preferences, project guidance takes precedence over global guidance, and document guidance takes precedence over both.\n\n${content}`
    : '';
}
export function writingGuidance(store: Store, documentId: string) {
  const document = store.getDocument(documentId);
  const global =
    store.db
      .select()
      .from(settings)
      .where(eq(settings.key, 'instructions'))
      .get()?.value ?? '';
  const project = store.db
    .select()
    .from(projects)
    .where(eq(projects.id, document.projectId))
    .get();
  return mergeWritingInstructions({
    global,
    project: project?.instructions ?? '',
    document: document.instructions,
  });
}

/** A JSON setting stored under one key with a revision for conflict detection. */
function readJSONSetting<T>(
  store: Store,
  key: string,
  schema: z.ZodType<T>,
  fallback: T,
) {
  const row = store.db
    .select()
    .from(settings)
    .where(eq(settings.key, key))
    .get();
  return {
    value: row ? schema.parse(JSON.parse(row.value)) : fallback,
    revision: row?.revision ?? 1,
  };
}
function saveJSONSetting<T>(
  store: Store,
  key: string,
  current: { value: T; revision: number },
  input: { value: T; revision: number },
  conflict: string,
) {
  if (current.revision !== input.revision) throw new AppError(409, conflict);
  const saved = { value: input.value, revision: input.revision + 1 };
  store.db
    .insert(settings)
    .values({
      key,
      value: JSON.stringify(saved.value),
      revision: saved.revision,
    })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value: JSON.stringify(saved.value), revision: saved.revision },
    })
    .run();
  return saved;
}

export const readFooterSettings = (store: Store) =>
  footerSettingsSchema.parse(
    readJSONSetting(store, 'footer', footerItemsSchema, defaultFooterItems),
  );
export const saveFooterSettings = (
  store: Store,
  input: ReturnType<typeof readFooterSettings>,
) =>
  store.db.transaction(() =>
    saveJSONSetting(
      store,
      'footer',
      readFooterSettings(store),
      input,
      'Footer settings changed elsewhere. Try again.',
    ),
  );
export const readShortcutSettings = (store: Store) =>
  shortcutSettingsSchema.parse(
    readJSONSetting(store, 'shortcuts', shortcutOverridesSchema, {}),
  );
export const saveShortcutSettings = (
  store: Store,
  input: ReturnType<typeof readShortcutSettings>,
) =>
  store.db.transaction(() =>
    saveJSONSetting(
      store,
      'shortcuts',
      readShortcutSettings(store),
      input,
      'Shortcuts changed elsewhere. Try again.',
    ),
  );
