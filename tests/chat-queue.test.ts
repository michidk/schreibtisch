import { expect, test } from 'bun:test';
import { and, asc, eq } from 'drizzle-orm';
import { openStore } from '../src/server/store';
import {
  conversations,
  messages,
  runs,
  settings,
} from '../src/server/db/schema';
import { cancelQueuedRun, moveQueuedRun } from '../src/server/chat-queue';
import { createRuntime } from '../src/server/api';
import { readProviderConfiguration } from '../src/server/ai-providers';

function addConversation(store: ReturnType<typeof openStore>) {
  const document = store.createDocument('Queue test');
  const id = crypto.randomUUID();
  store.db
    .insert(conversations)
    .values({ id, documentId: document.id, title: 'Chat', createdAt: 1 })
    .run();
  return { id, document };
}

test('queued messages reorder deterministically, stay scoped, and reject stale actions', () => {
  const store = openStore(':memory:');
  try {
    const first = addConversation(store);
    const other = addConversation(store);
    for (const [id, conversation, status] of [
      ['a', first, 'queued'],
      ['b', first, 'queued'],
      ['c', first, 'queued'],
      ['running', first, 'running'],
      ['other', other, 'queued'],
    ] as const) {
      store.db
        .insert(runs)
        .values({
          id,
          conversationId: conversation.id,
          documentId: conversation.document.id,
          generation: 1,
          status,
          input: id,
          createdAt: 100,
          updatedAt: 100,
        })
        .run();
    }
    const order = () =>
      store.db
        .select()
        .from(runs)
        .where(
          and(eq(runs.conversationId, first.id), eq(runs.status, 'queued')),
        )
        .orderBy(asc(runs.createdAt), asc(runs.id))
        .all()
        .map((run) => run.id);
    moveQueuedRun(store, 'b', 'up');
    expect(order()).toEqual(['b', 'a', 'c']);
    moveQueuedRun(store, 'b', 'down');
    expect(order()).toEqual(['a', 'b', 'c']);
    moveQueuedRun(store, 'c', 'first');
    expect(order()).toEqual(['c', 'a', 'b']);
    moveQueuedRun(store, 'c', 'up');
    moveQueuedRun(store, 'b', 'down');
    expect(order()).toEqual(['c', 'a', 'b']);
    cancelQueuedRun(store, 'a');
    expect(order()).toEqual(['c', 'b']);
    expect(() => cancelQueuedRun(store, 'running')).toThrow('already left');
    expect(() => moveQueuedRun(store, 'a', 'first')).toThrow('already left');
    expect(() => moveQueuedRun(store, 'missing', 'up')).toThrow('not found');
    expect(() => cancelQueuedRun(store, 'missing')).toThrow('not found');
    expect(
      store.db.select().from(runs).where(eq(runs.id, 'other')).get(),
    ).toMatchObject({ status: 'queued', createdAt: 100 });
    expect(
      store.db.select().from(runs).where(eq(runs.id, 'running')).get()?.status,
    ).toBe('running');
  } finally {
    store.close();
  }
});

const waitFor = async (condition: () => boolean) => {
  const deadline = Date.now() + 5000;
  while (!condition()) {
    if (Date.now() > deadline)
      throw new Error('Timed out waiting for chat queue');
    await Bun.sleep(5);
  }
};

test('chat API lists, reorders, cancels and steers queued messages ahead of remaining work', async () => {
  const environment = {
    AI_BASE_URL: process.env.AI_BASE_URL,
    AI_API_KEY: process.env.AI_API_KEY,
    UPSTREAM_TOKEN: process.env.UPSTREAM_TOKEN,
    AUTH_MODE: process.env.AUTH_MODE,
    AI_CONCURRENCY: process.env.AI_CONCURRENCY,
  };
  const captured: Record<string, unknown>[] = [];
  const release = Promise.withResolvers<void>();
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      captured.push((await request.json()) as Record<string, unknown>);
      const first = captured.length === 1 || captured.length === 4;
      return new Response(
        new ReadableStream({
          async start(controller) {
            const send = (content: string, finish: boolean) =>
              controller.enqueue(
                new TextEncoder().encode(
                  `data: ${JSON.stringify({ id: 'queue', object: 'chat.completion.chunk', created: 1, model: 'test', choices: [{ index: 0, delta: { role: 'assistant', content }, finish_reason: finish ? 'stop' : null }] })}\n\n`,
                ),
              );
            send(first ? 'Partial reply' : 'Finished reply', !first);
            if (first) await release.promise;
            controller.enqueue(new TextEncoder().encode('data: [DONE]\n\n'));
            controller.close();
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      );
    },
  });
  process.env.AI_BASE_URL = `http://127.0.0.1:${server.port}/v1`;
  process.env.AI_API_KEY = 'test-key';
  process.env.UPSTREAM_TOKEN = 'queue-test';
  process.env.AUTH_MODE = 'upstream';
  process.env.AI_CONCURRENCY = '1';
  const runtime = createRuntime(':memory:');
  const conversation = addConversation(runtime.store);
  const call = (path: string, method = 'GET', body?: unknown) =>
    runtime.api(
      new Request(`https://writing.example/api/${path}`, {
        method,
        headers: {
          'content-type': 'application/json',
          'x-schreibtisch-gate': 'queue-test',
          origin: 'https://writing.example',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
  const chat = () =>
    call(`conversations/${conversation.id}`).then((response) =>
      response.json(),
    );
  const send = async (message: string) => {
    const response = await call(`conversations/${conversation.id}`, 'POST', {
      message,
    });
    expect(response.status).toBe(202);
    return (await response.json()).id as string;
  };
  const action = (id: string, value: string) =>
    call(`runs/${id}`, 'PATCH', { action: value });
  try {
    const configuration = readProviderConfiguration(runtime.store);
    configuration.value.providers[0]!.protocol = 'chat';
    configuration.value.tasks.chat.model = 'test';
    runtime.store.db
      .update(settings)
      .set({ value: JSON.stringify(configuration.value) })
      .where(eq(settings.key, 'ai-providers'))
      .run();
    const runningId = await send('Original task');
    await waitFor(
      () =>
        runtime.store.db.select().from(runs).where(eq(runs.id, runningId)).get()
          ?.output === 'Partial reply',
    );
    const firstId = await send('First queued');
    const cancelId = await send('Cancel this');
    const steerId = await send('Steer this');
    expect(
      (await chat()).runs
        .filter((run: { status: string }) => run.status === 'queued')
        .map((run: { input: string }) => run.input),
    ).toEqual(['First queued', 'Cancel this', 'Steer this']);
    expect((await action(steerId, 'up')).status).toBe(200);
    expect((await action(steerId, 'down')).status).toBe(200);
    expect((await action(cancelId, 'cancel')).status).toBe(200);
    expect((await action(runningId, 'cancel')).status).toBe(409);
    expect((await action(runningId, 'steer')).status).toBe(409);
    expect((await action('missing', 'up')).status).toBe(404);
    expect((await action(firstId, 'invalid')).status).toBe(400);
    expect((await action(steerId, 'steer')).status).toBe(200);
    await waitFor(
      () =>
        runtime.store.db.select().from(runs).where(eq(runs.id, firstId)).get()
          ?.status === 'completed',
    );
    const final = await chat();
    expect(
      final.messages
        .filter((message: { role: string }) => message.role === 'user')
        .map((message: { content: string }) => message.content),
    ).toEqual(['Original task', 'Steer this', 'First queued']);
    expect(
      final.runs.find((run: { id: string }) => run.id === runningId),
    ).toMatchObject({
      status: 'cancelled',
      output: 'Partial reply',
      error: 'Interrupted by a steering message',
    });
    expect(
      final.runs.find((run: { id: string }) => run.id === cancelId)?.status,
    ).toBe('cancelled');
    expect(captured).toHaveLength(3);
    expect(JSON.stringify(captured[1])).toContain('Partial reply');
    expect(JSON.stringify(captured[1])).toContain('Steer this');
    expect(
      runtime.store.db
        .select()
        .from(messages)
        .where(eq(messages.conversationId, conversation.id))
        .all()
        .filter((message) => message.content === 'Partial reply'),
    ).toHaveLength(1);
    expect((await action(steerId, 'up')).status).toBe(409);
    const deletingId = await send('Delete this running reply');
    await waitFor(
      () =>
        runtime.store.db
          .select()
          .from(runs)
          .where(eq(runs.id, deletingId))
          .get()?.output === 'Partial reply',
    );
    await send('Never send this queued message');
    expect(
      (await call(`conversations/${conversation.id}`, 'DELETE')).status,
    ).toBe(200);
    expect(
      runtime.store.db
        .select()
        .from(messages)
        .where(eq(messages.conversationId, conversation.id))
        .all(),
    ).toEqual([]);
    expect(
      runtime.store.db
        .select()
        .from(runs)
        .where(eq(runs.conversationId, conversation.id))
        .all(),
    ).toEqual([]);
    expect(captured).toHaveLength(4);
    expect((await call(`conversations/${conversation.id}`, 'GET')).status).toBe(
      404,
    );
    expect(runtime.store.getDocument(conversation.document.id).title).toBe(
      'Queue test',
    );
  } finally {
    release.resolve();
    await runtime.close();
    await server.stop(true);
    for (const [key, value] of Object.entries(environment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
