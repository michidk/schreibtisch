import { and, asc, eq } from 'drizzle-orm';
import { runs } from './db/schema';
import { AppError, type Store } from './store';

export function cancelQueuedRun(store: Store, id: string) {
  const cancelled = store.db
    .update(runs)
    .set({ status: 'cancelled', updatedAt: Date.now() })
    .where(and(eq(runs.id, id), eq(runs.status, 'queued')))
    .returning()
    .get();
  if (!cancelled) {
    const exists = store.db.select().from(runs).where(eq(runs.id, id)).get();
    throw new AppError(
      exists ? 409 : 404,
      exists
        ? 'This message has already left the queue'
        : 'Queued message not found',
    );
  }
  store.emit('run', cancelled.documentId, { id });
}

export function moveQueuedRun(
  store: Store,
  id: string,
  direction: 'up' | 'down' | 'first',
) {
  return store.db.transaction(() => {
    const run = store.db.select().from(runs).where(eq(runs.id, id)).get();
    if (!run) throw new AppError(404, 'Queued message not found');
    if (run.status !== 'queued')
      throw new AppError(409, 'This message has already left the queue');
    const queue = store.db
      .select()
      .from(runs)
      .where(
        and(
          eq(runs.conversationId, run.conversationId),
          eq(runs.status, 'queued'),
        ),
      )
      .orderBy(asc(runs.createdAt), asc(runs.id))
      .all();
    const index = queue.findIndex((item) => item.id === id);
    const target =
      direction === 'first'
        ? 0
        : direction === 'up'
          ? Math.max(0, index - 1)
          : Math.min(queue.length - 1, index + 1);
    const firstTime = queue[0]!.createdAt;
    queue.splice(index, 1);
    queue.splice(target, 0, run);
    for (const [position, item] of queue.entries())
      store.db
        .update(runs)
        .set({ createdAt: firstTime + position, updatedAt: Date.now() })
        .where(eq(runs.id, item.id))
        .run();
    store.emit('run', run.documentId, { id });
    return run;
  });
}
