import { and, count, eq, inArray } from 'drizzle-orm';
import { projects, documents, documentNotes, settings } from './db/schema';
import { AppError, type Store } from './store';

export function listProjects(store: Store) {
  return store.db
    .select({
      id: projects.id,
      name: projects.name,
      revision: projects.revision,
      instructions: projects.instructions,
      archived: projects.archived,
      documentCount: count(documents.id),
    })
    .from(projects)
    .leftJoin(documents, eq(documents.projectId, projects.id))
    .groupBy(projects.id)
    .all();
}
export function getProject(store: Store, id: string, revision: number) {
  const project = store.db
    .select()
    .from(projects)
    .where(eq(projects.id, id))
    .get();
  if (!project) throw new AppError(404, 'Project not found');
  if (project.revision !== revision)
    throw new AppError(
      409,
      'Project changed elsewhere. Reload before trying again.',
    );
  return project;
}
export function setProjectArchived(
  store: Store,
  id: string,
  revision: number,
  archived: boolean,
) {
  return store.db.transaction(() => {
    const project = getProject(store, id, revision);
    if (project.archived === archived)
      throw new AppError(
        409,
        archived ? 'Project is already archived' : 'Project is already active',
      );
    store.db
      .update(projects)
      .set({ archived, revision: revision + 1 })
      .where(eq(projects.id, id))
      .run();
    // Restoring opens a fresh collaboration generation, rejecting stale offline edits.
    if (!archived) {
      const restored = store.db
        .select()
        .from(documents)
        .where(and(eq(documents.projectId, id), eq(documents.archived, false)))
        .all();
      for (const document of restored) {
        store.db
          .update(documents)
          .set({
            generation: document.generation + 1,
            revision: document.revision + 1,
          })
          .where(eq(documents.id, document.id))
          .run();
        for (const note of store.db
          .select()
          .from(documentNotes)
          .where(eq(documentNotes.documentId, document.id))
          .all()) {
          if (note.anchor?.generation === document.generation)
            store.db
              .update(documentNotes)
              .set({
                anchor: { ...note.anchor, generation: document.generation + 1 },
                revision: note.revision + 1,
              })
              .where(eq(documentNotes.id, note.id))
              .run();
        }
      }
    }
    store.emit('projects', null);
  });
}
export function deleteProject(store: Store, id: string, revision: number) {
  store.db.transaction(() => {
    getProject(store, id, revision);
    if (
      store.db
        .select({ id: documents.id })
        .from(documents)
        .where(eq(documents.projectId, id))
        .limit(1)
        .get()
    )
      throw new AppError(
        409,
        'This project contains documents, including archived documents. Move or delete them first, or archive the project.',
      );
    store.db
      .delete(settings)
      .where(
        inArray(settings.key, [
          `writing-style:project:${id}`,
          `metadata-properties:project:${id}`,
        ]),
      )
      .run();
    store.db.delete(projects).where(eq(projects.id, id)).run();
    store.emit('projects', null);
  });
}
