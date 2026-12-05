import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { settings, projects, documents } from './db/schema';
import { AppError, type Store } from './store';
import { propertySettingsSchema } from '../modules/metadata/definitions';
import { metadataSchema } from '../modules/metadata/schema';

const settingsKey = (projectId: string | null) =>
  projectId === null
    ? 'metadata-properties:global'
    : `metadata-properties:project:${projectId}`;
export function readProperties(db: Store['db'], projectId: string | null) {
  if (
    projectId !== null &&
    !db.select().from(projects).where(eq(projects.id, projectId)).get()
  )
    throw new AppError(404, 'Project not found');
  const row = db
    .select()
    .from(settings)
    .where(eq(settings.key, settingsKey(projectId)))
    .get();
  return row
    ? propertySettingsSchema.parse({
        fields: JSON.parse(row.value),
        revision: row.revision,
      })
    : { fields: [], revision: 1 };
}
export function resolvedProperties(db: Store['db'], projectId: string) {
  return [
    ...readProperties(db, null).fields.map((field) => ({
      ...field,
      projectId: null,
    })),
    ...readProperties(db, projectId).fields.map((field) => ({
      ...field,
      projectId,
    })),
  ];
}
export function saveProperties(
  store: Store,
  projectId: string | null,
  input: z.infer<typeof propertySettingsSchema>,
) {
  return store.db.transaction(() => {
    const parsed = propertySettingsSchema.parse(input);
    const current = readProperties(store.db, projectId);
    if (current.revision !== parsed.revision)
      throw new AppError(
        409,
        'Property definitions changed elsewhere. Reload before saving.',
      );
    const others =
      projectId === null
        ? store.db
            .select()
            .from(projects)
            .all()
            .flatMap((project) => readProperties(store.db, project.id).fields)
        : readProperties(store.db, null).fields;
    const affected = store.db
      .select({ metadata: documents.metadata })
      .from(documents)
      .where(
        projectId === null ? undefined : eq(documents.projectId, projectId),
      )
      .all()
      .map((document) => metadataSchema.parse(document.metadata));
    for (const field of parsed.fields) {
      if (
        others.some(
          (other) => other.key.toLowerCase() === field.key.toLowerCase(),
        )
      )
        throw new AppError(
          409,
          `“${field.key}” is already defined in ${projectId === null ? 'a project' : 'global settings'}.`,
        );
      const previous = current.fields.find((old) => old.key === field.key);
      if (previous && previous.type !== field.type)
        throw new AppError(
          409,
          'Property types cannot change. Create a new property instead.',
        );
      if (
        affected.some((document) => {
          const value = document[field.key];
          return value && value.type !== field.type;
        })
      )
        throw new AppError(
          409,
          `“${field.key}” has existing values of a different type.`,
        );
    }
    const result = { fields: parsed.fields, revision: current.revision + 1 };
    store.db
      .insert(settings)
      .values({
        key: settingsKey(projectId),
        value: JSON.stringify(result.fields),
        revision: result.revision,
      })
      .onConflictDoUpdate({
        target: settings.key,
        set: {
          value: JSON.stringify(result.fields),
          revision: result.revision,
        },
      })
      .run();
    store.emit('properties', null);
    return result;
  });
}
