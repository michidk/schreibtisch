import { test, expect } from 'bun:test';
import { openStore } from '../src/server/store';
import { conversations, messages, runs, assets } from '../src/server/db/schema';
test('archiving hides documents, unarchiving restores them, deletion removes dependent records', () => {
  const store = openStore(':memory:');
  try {
    const d = store.createDocument('Finished piece');
    const id = crypto.randomUUID();
    store.db
      .insert(conversations)
      .values({ id, documentId: d.id, title: 'Chat', createdAt: Date.now() })
      .run();
    store.db
      .insert(messages)
      .values({
        id: crypto.randomUUID(),
        conversationId: id,
        role: 'user',
        content: 'Keep it',
        createdAt: Date.now(),
      })
      .run();
    store.db
      .insert(runs)
      .values({
        id: crypto.randomUUID(),
        conversationId: id,
        documentId: d.id,
        generation: 1,
        status: 'queued',
        input: 'Write',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      })
      .run();
    store.archive(d.id);
    expect(store.listDocuments()).toHaveLength(0);
    expect(store.listDocuments(true).map((v) => v.id)).toEqual([d.id]);
    expect(store.db.select().from(runs).get()?.status).toBe('cancelled');
    store.unarchive(d.id);
    expect(store.listDocuments()).toHaveLength(1);
    expect(store.listDocuments(true)).toHaveLength(0);
    expect(() => store.deleteDocument(d.id)).toThrow('Archive');
    store.archive(d.id);
    store.deleteDocument(d.id);
    expect(store.listDocuments(true)).toHaveLength(0);
    expect(store.db.select().from(conversations).all()).toHaveLength(0);
    expect(store.db.select().from(messages).all()).toHaveLength(0);
    expect(() => store.getDocument(d.id)).toThrow('not found');
  } finally {
    store.close();
  }
});
