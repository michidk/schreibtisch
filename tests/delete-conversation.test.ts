import { expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { createRuntime } from '../src/server/api';
import { conversations, messages, runs } from '../src/server/db/schema';

test('deleting a conversation removes only its history and queued work, not the document or other chats', async () => {
  const previous = {
    AUTH_MODE: process.env.AUTH_MODE,
    UPSTREAM_TOKEN: process.env.UPSTREAM_TOKEN,
  };
  process.env.AUTH_MODE = 'upstream';
  process.env.UPSTREAM_TOKEN = 'delete-chat-test';
  const runtime = createRuntime(':memory:');
  const document = runtime.store.createDocument('Keep my writing');
  const call = (path: string, method: string) =>
    runtime.api(
      new Request(`https://writing.example/api/${path}`, {
        method,
        headers: {
          'x-schreibtisch-gate': 'delete-chat-test',
          origin: 'https://writing.example',
        },
      }),
    );
  try {
    for (const id of ['delete', 'keep']) {
      runtime.store.db
        .insert(conversations)
        .values({ id, documentId: document.id, title: id, createdAt: 1 })
        .run();
      runtime.store.db
        .insert(messages)
        .values({
          id,
          conversationId: id,
          role: 'user',
          content: id,
          createdAt: 1,
        })
        .run();
      runtime.store.db
        .insert(runs)
        .values({
          id,
          conversationId: id,
          documentId: document.id,
          generation: document.generation,
          input: id,
          status: 'queued',
          createdAt: 1,
          updatedAt: 1,
        })
        .run();
    }
    const response = await call('conversations/delete', 'DELETE');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect((await call('conversations/delete', 'GET')).status).toBe(404);
    expect((await call('conversations/delete', 'DELETE')).status).toBe(404);
    expect(
      runtime.store.db
        .select()
        .from(messages)
        .all()
        .map((row) => row.id),
    ).toEqual(['keep']);
    expect(
      runtime.store.db
        .select()
        .from(runs)
        .all()
        .map((row) => row.id),
    ).toEqual(['keep']);
    expect(runtime.store.getDocument(document.id).title).toBe(
      'Keep my writing',
    );
    expect((await call('conversations/keep', 'GET')).status).toBe(200);
    expect((await call('conversations/keep', 'DELETE')).status).toBe(200);
    expect(runtime.store.db.select().from(conversations).all()).toEqual([]);
    expect(
      runtime.store.db
        .select()
        .from(runs)
        .where(eq(runs.conversationId, 'keep'))
        .all(),
    ).toEqual([]);
    expect(runtime.store.getDocument(document.id).id).toBe(document.id);
  } finally {
    await runtime.close();
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
