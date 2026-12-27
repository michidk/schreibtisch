import { expect, test } from 'bun:test';
import { openStore } from '../src/server/store';
import { conversations, messages, settings } from '../src/server/db/schema';
import {
  generateConversationTitle,
  renameConversation,
} from '../src/server/chat-titles';
import { readProviderConfiguration } from '../src/server/ai-providers';
import { eq } from 'drizzle-orm';
import { createRuntime } from '../src/server/api';
import { conversationSchema } from '../src/lib/api';
import { Database } from 'bun:sqlite';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { migrate } from 'drizzle-orm/bun-sqlite/migrator';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

async function fixture(
  respond: (request: Request) => Promise<Response>,
  run: (store: ReturnType<typeof openStore>, id: string) => Promise<void>,
) {
  const previous = {
    base: process.env.AI_BASE_URL,
    key: process.env.AI_API_KEY,
  };
  const server = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: respond });
  process.env.AI_BASE_URL = `http://127.0.0.1:${server.port}/v1`;
  process.env.AI_API_KEY = 'test-key';
  const store = openStore(':memory:');
  const document = store.createDocument('Draft');
  const id = crypto.randomUUID();
  store.db
    .insert(conversations)
    .values({ id, documentId: document.id, title: 'Chat 1', createdAt: 1 })
    .run();
  store.db
    .insert(messages)
    .values({
      id: crypto.randomUUID(),
      conversationId: id,
      role: 'user',
      content: 'Please fix the spelling mistakes',
      createdAt: 2,
    })
    .run();
  const config = readProviderConfiguration(store);
  config.value.tasks.chat = { providerId: 'managed', model: 'expensive-chat' };
  config.value.tasks.chatTitle = {
    providerId: 'managed',
    model: 'small-title-model',
  };
  store.db
    .update(settings)
    .set({ value: JSON.stringify(config.value) })
    .where(eq(settings.key, 'ai-providers'))
    .run();
  try {
    await run(store, id);
  } finally {
    store.close();
    server.stop(true);
    if (previous.base === undefined) delete process.env.AI_BASE_URL;
    else process.env.AI_BASE_URL = previous.base;
    if (previous.key === undefined) delete process.env.AI_API_KEY;
    else process.env.AI_API_KEY = previous.key;
  }
}

const answer = (text: string) =>
  Response.json({
    id: 'title',
    object: 'response',
    created_at: 1,
    model: 'small-title-model',
    output: [
      {
        id: 'message',
        type: 'message',
        role: 'assistant',
        status: 'completed',
        content: [{ type: 'output_text', text, annotations: [] }],
      },
    ],
    usage: { input_tokens: 10, output_tokens: 4, total_tokens: 14 },
  });

test('chat titles use the separate lightweight model once and preserve manual renames', async () => {
  const requests: Record<string, unknown>[] = [];
  await fixture(
    async (request) => {
      requests.push((await request.json()) as Record<string, unknown>);
      return answer('Spelling corrections');
    },
    async (store, id) => {
      await generateConversationTitle(store, id, new AbortController().signal);
      expect(store.db.select().from(conversations).get()).toMatchObject({
        title: 'Spelling corrections',
        titleSource: 'generated',
      });
      expect(requests[0]?.model).toBe('small-title-model');
      expect(JSON.stringify(requests[0])).toContain('spelling mistakes');
      await generateConversationTitle(store, id, new AbortController().signal);
      expect(requests).toHaveLength(1);
      renameConversation(store, id, { title: '  My own name  ' });
      await generateConversationTitle(store, id, new AbortController().signal);
      expect(store.db.select().from(conversations).get()).toMatchObject({
        title: 'My own name',
        titleSource: 'manual',
      });
      expect(requests).toHaveLength(1);
    },
  );
});

test('a manual rename wins over an in-flight generated title, even when it matches the placeholder', async () => {
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  await fixture(
    async () => {
      started.resolve();
      await release.promise;
      return answer('Generated name');
    },
    async (store, id) => {
      const generation = generateConversationTitle(
        store,
        id,
        new AbortController().signal,
      );
      await started.promise;
      renameConversation(store, id, { title: 'Chat 1' });
      release.resolve();
      await generation;
      expect(store.db.select().from(conversations).get()).toMatchObject({
        title: 'Chat 1',
        titleSource: 'manual',
      });
    },
  );
});

test('explicitly disabled chat titles never request a model; failures leave the chat intact', async () => {
  let requests = 0;
  await fixture(
    async () => {
      requests++;
      return new Response('Unavailable', { status: 503 });
    },
    async (store, id) => {
      await generateConversationTitle(store, id, new AbortController().signal);
      expect(requests).toBe(1);
      const config = readProviderConfiguration(store);
      const legacy = JSON.parse(JSON.stringify(config.value));
      legacy.tasks.chatTitle = { providerId: '', model: '', disabled: true };
      store.db
        .update(settings)
        .set({ value: JSON.stringify(legacy) })
        .where(eq(settings.key, 'ai-providers'))
        .run();
      expect(readProviderConfiguration(store).value.tasks.chatTitle).toEqual({
        providerId: '',
        model: '',
        disabled: true,
      });
      await generateConversationTitle(store, id, new AbortController().signal);
      expect(requests).toBe(1);
      expect(store.db.select().from(conversations).get()?.title).toBe('Chat 1');
      expect(store.db.select().from(messages).all()).toHaveLength(1);
    },
  );
});

test('conversation rename API validates and persists manual names without an AI model', async () => {
  const previous = process.env.UPSTREAM_TOKEN;
  process.env.UPSTREAM_TOKEN = 'title-test';
  const runtime = createRuntime(':memory:');
  const document = runtime.store.createDocument('Draft');
  const id = crypto.randomUUID();
  runtime.store.db
    .insert(conversations)
    .values({ id, documentId: document.id, title: 'Chat 1', createdAt: 1 })
    .run();
  const rename = (title: string, conversationId: string = id) =>
    runtime.api(
      new Request(
        `https://writing.example/api/conversations/${conversationId}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'x-schreibtisch-gate': 'title-test',
            Origin: 'https://writing.example',
          },
          body: JSON.stringify({ title }),
        },
      ),
    );
  try {
    const created = await runtime.api(
      new Request(
        `https://writing.example/api/documents/${document.id}/conversations`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-schreibtisch-gate': 'title-test',
            Origin: 'https://writing.example',
          },
          body: '{}',
        },
      ),
    );
    expect(created.status).toBe(201);
    expect(conversationSchema.parse(await created.json()).titleSource).toBe(
      'pending',
    );
    expect((await rename(' ')).status).toBe(400);
    expect((await rename('a'.repeat(121))).status).toBe(400);
    const response = await rename('  My spelling review  ');
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      title: 'My spelling review',
      titleSource: 'manual',
    });
    expect((await rename('Missing', 'missing')).status).toBe(404);
  } finally {
    await runtime.close();
    if (previous === undefined) delete process.env.UPSTREAM_TOKEN;
    else process.env.UPSTREAM_TOKEN = previous;
  }
});

test('chat title migration preserves existing custom titles and makes numbered chats eligible for naming', () => {
  const dir = mkdtempSync(join(tmpdir(), 'chat-title-migration-'));
  const migrations = join(dir, 'drizzle');
  mkdirSync(join(migrations, 'meta'), { recursive: true });
  const journal = JSON.parse(
    readFileSync('drizzle/meta/_journal.json', 'utf8'),
  );
  journal.entries = journal.entries.filter(
    (entry: { idx: number }) => entry.idx < 8,
  );
  writeFileSync(
    join(migrations, 'meta/_journal.json'),
    JSON.stringify(journal),
  );
  for (const entry of journal.entries)
    copyFileSync(
      `drizzle/${entry.tag}.sql`,
      join(migrations, `${entry.tag}.sql`),
    );
  const path = join(dir, 'old.sqlite');
  const sqlite = new Database(path);
  try {
    migrate(drizzle(sqlite), { migrationsFolder: migrations });
    sqlite.exec(
      "INSERT INTO projects (id, name) VALUES ('default', 'General')",
    );
    sqlite
      .query(
        'INSERT INTO documents (id, projectId, state, createdAt, updatedAt, savedAt) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run('doc', 'default', Buffer.alloc(0), 1, 1, 1);
    sqlite.exec(
      "INSERT INTO conversations (id, documentId, title, createdAt) VALUES ('numbered', 'doc', 'Chat 1', 1), ('custom', 'doc', 'My review', 2)",
    );
    sqlite.close();
    const store = openStore(path);
    try {
      expect(
        store.db
          .select()
          .from(conversations)
          .where(eq(conversations.id, 'numbered'))
          .get(),
      ).toMatchObject({ title: 'Chat 1', titleSource: 'pending' });
      expect(
        store.db
          .select()
          .from(conversations)
          .where(eq(conversations.id, 'custom'))
          .get(),
      ).toMatchObject({ title: 'My review', titleSource: 'manual' });
    } finally {
      store.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
