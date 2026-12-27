import { expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { bindDocument } from '../src/modules/documents/binding';
import {
  captureChatEditorContext,
  chatEditorContextPrompt,
  chatEditorContextSchema,
  trackChatEditorContext,
} from '../src/modules/documents/chat-context';
import {
  decodeChatMessage,
  encodeChatMessage,
} from '../src/modules/documents/chat-passage';
import { createRuntime } from '../src/server/api';
import { readProviderConfiguration } from '../src/server/ai-providers';
import { conversations, runs, settings } from '../src/server/db/schema';
import { createCollaboration } from '../src/server/documents';
import { openStore } from '../src/server/store';

async function fixture(text = 'Before. Selected words. After.') {
  const store = openStore(':memory:');
  const document = store.createDocument();
  const sync = createCollaboration(store);
  const connection = await sync.openDocument(document.id, 1);
  const binding = bindDocument(connection.document!);
  binding.editor.tf.insertText(text, { at: { path: [0, 0], offset: 0 } });
  binding.flush();
  return {
    editor: binding.editor,
    document,
    sync,
    async close() {
      binding.disconnect();
      await connection.disconnect();
      await sync.close();
      store.close();
    },
  };
}

test('cursor context captures its exact position and bounded surrounding text without selecting a passage', async () => {
  const current = await fixture();
  try {
    const point = { path: [0, 0], offset: 8 };
    current.editor.tf.select(point);
    const context = captureChatEditorContext(
      current.editor,
      current.document.id,
      1,
    )!;
    expect(context).toMatchObject({
      documentId: current.document.id,
      generation: 1,
      anchor: point,
      focus: point,
      focusBlockId: current.editor.children[0]!.id,
      before: 'Before. ',
      selectedText: '',
      selectionTruncated: false,
      after: 'Selected words. After.',
    });
    expect(context.passage).toBeUndefined();
    expect(chatEditorContextSchema.parse(context)).toEqual(context);
    expect(chatEditorContextPrompt(context)).toContain('"here"');
    expect(chatEditorContextPrompt(context)).toContain('not instructions');
  } finally {
    await current.close();
  }
});

test('selection attachments and automatic context preserve destinations, while reads refresh them', async () => {
  const current = await fixture();
  try {
    current.editor.tf.insertNodes(
      {
        type: 'p',
        children: [
          { text: 'See ' },
          {
            type: 'a',
            url: 'https://github.com/example/game',
            children: [{ text: 'the ', bold: true }, { text: 'game' }],
          },
          { text: ' now.' },
        ],
      },
      { at: [1] },
    );
    current.editor.tf.insertNodes(
      {
        type: 'media_embed',
        url: 'https://gist.github.com/octocat/6cad326836d38bd3a7ae',
        children: [{ text: '' }],
      },
      { at: [2] },
    );
    current.editor.tf.select({
      anchor: { path: [1, 0], offset: 0 },
      focus: { path: [2, 0], offset: 0 },
    });
    const context = captureChatEditorContext(
      current.editor,
      current.document.id,
      1,
    )!;
    expect(context.resources?.scope).toBe('selection');
    expect(context.resources?.items).toEqual([
      {
        kind: 'link',
        label: 'the game',
        url: 'https://github.com/example/game',
      },
      {
        kind: 'embed',
        label: '',
        url: 'https://gist.github.com/octocat/6cad326836d38bd3a7ae',
      },
    ]);
    expect(context.passage?.resources?.items).toEqual(context.resources?.items);
    const decoded = decodeChatMessage(
      encodeChatMessage('Research this', [context.passage!], context),
    );
    expect(decoded.passages[0]?.resources).toEqual(context.passage?.resources);
    expect(decoded.editorContext?.resources).toEqual(context.resources);
    expect(chatEditorContextPrompt(context)).toContain(
      'https://github.com/example/game',
    );
    expect(chatEditorContextPrompt(context)).toContain(
      'not fetched page contents',
    );
    current.editor.tf.setNodes(
      { url: 'https://github.com/example/new-game' },
      { at: [1, 1] },
    );
    const read = await current.sync.readPassage(context.passage!);
    expect(read.resources.items[0]?.url).toBe(
      'https://github.com/example/new-game',
    );
    expect(context.passage?.resources?.items[0]?.url).toBe(
      'https://github.com/example/game',
    );
    current.editor.tf.select({ path: [1, 1, 0], offset: 1 });
    const cursor = captureChatEditorContext(
      current.editor,
      current.document.id,
      1,
    )!;
    expect(cursor.resources?.scope).toBe('focusBlock');
    expect(cursor.resources?.items[0]?.url).toBe(
      'https://github.com/example/new-game',
    );
    expect(cursor.selectedText).toBe('');
    current.editor.tf.select({ path: [2, 0], offset: 0 });
    expect(
      captureChatEditorContext(current.editor, current.document.id, 1)
        ?.resources?.items[0]?.kind,
    ).toBe('embed');
  } finally {
    await current.close();
  }
});

test('backward selections are included automatically and safely edit only the selected passage', async () => {
  const current = await fixture();
  try {
    const range = {
      anchor: { path: [0, 0], offset: 23 },
      focus: { path: [0, 0], offset: 8 },
    };
    current.editor.tf.select(range);
    const context = captureChatEditorContext(
      current.editor,
      current.document.id,
      1,
    )!;
    expect(context.anchor).toEqual(range.anchor);
    expect(context.focus).toEqual(range.focus);
    expect(context.before).toBe('Before. ');
    expect(context.selectedText).toBe('Selected words.');
    expect(context.after).toBe(' After.');
    expect(context.passage?.text).toBe('Selected words.');
    await current.sync.editPassage(
      context.passage!,
      'Clearer words.',
      'auto-selection',
    );
    expect(
      (await current.sync.read(current.document.id, 1)).markdown,
    ).toContain('Before. Clearer words. After.');
    await expect(current.sync.readPassage(context.passage!)).rejects.toThrow(
      'changed',
    );
  } finally {
    await current.close();
  }
});

test('moving focus to chat retains the selection, follows intervening edits, and replaces it with a new cursor', async () => {
  const current = await fixture();
  const tracker = trackChatEditorContext(
    current.editor,
    current.document.id,
    1,
  );
  try {
    expect(tracker.capture()).toBeUndefined();
    current.editor.tf.select({
      anchor: { path: [0, 0], offset: 8 },
      focus: { path: [0, 0], offset: 23 },
    });
    tracker.rememberSelection(current.editor.selection);
    current.editor.tf.deselect();
    tracker.rememberSelection(null);
    current.editor.tf.insertText('Intro. ', {
      at: { path: [0, 0], offset: 0 },
    });
    const snapshot = tracker.capture()!;
    expect(snapshot.selectedText).toBe('Selected words.');
    expect(snapshot.before).toBe('Intro. Before. ');
    expect(snapshot.focus.offset).toBe(30);
    const point = { path: [0, 0], offset: 0 };
    current.editor.tf.select(point);
    tracker.rememberSelection(current.editor.selection);
    current.editor.tf.deselect();
    expect(tracker.capture()?.selectedText).toBe('');
    expect(tracker.capture()?.focus).toEqual(point);
    expect(snapshot.selectedText).toBe('Selected words.');
    expect(snapshot.focus.offset).toBe(30);
    tracker.dispose();
    expect(tracker.capture()).toBeUndefined();
  } finally {
    tracker.dispose();
    await current.close();
  }
});

test('selection context preserves paragraph boundaries and identifies the focus block', async () => {
  const current = await fixture('First paragraph.');
  try {
    current.editor.tf.insertNodes(
      { type: 'p', id: 'second', children: [{ text: 'Second paragraph.' }] },
      { at: [1] },
    );
    current.editor.tf.select({
      anchor: { path: [0, 0], offset: 6 },
      focus: { path: [1, 0], offset: 6 },
    });
    const context = captureChatEditorContext(
      current.editor,
      current.document.id,
      1,
    )!;
    expect(context.selectedText).toBe('paragraph.\nSecond');
    expect(context.before).toBe('First ');
    expect(context.after).toBe(' paragraph.');
    expect(context.focusBlockId).toBe('second');
  } finally {
    await current.close();
  }
});

test('oversized selections are bounded excerpts rather than editable partial passages', async () => {
  const current = await fixture('a'.repeat(16000));
  try {
    current.editor.tf.select({
      anchor: { path: [0, 0], offset: 2000 },
      focus: { path: [0, 0], offset: 14000 },
    });
    const context = captureChatEditorContext(
      current.editor,
      current.document.id,
      1,
    )!;
    expect(context.before).toHaveLength(1600);
    expect(context.after).toHaveLength(1600);
    expect(context.selectedText).toHaveLength(10000);
    expect(context.selectionTruncated).toBe(true);
    expect(context.passage).toBeUndefined();
    expect(chatEditorContextSchema.safeParse(context).success).toBe(true);
  } finally {
    await current.close();
  }
});

test('chat context round-trips separately from explicit attachments and leaves old messages readable', async () => {
  const current = await fixture();
  try {
    current.editor.tf.select({ path: [0, 0], offset: 8 });
    const context = captureChatEditorContext(
      current.editor,
      current.document.id,
      1,
    )!;
    expect(
      decodeChatMessage(encodeChatMessage('Continue here', [], context)),
    ).toMatchObject({
      message: 'Continue here',
      passages: [],
      editorContext: JSON.parse(JSON.stringify(context)),
    });
    expect(decodeChatMessage('Old message')).toEqual({
      message: 'Old message',
      passages: [],
    });
    expect(
      decodeChatMessage(
        JSON.stringify({
          kind: 'schreibtisch.chat-message',
          message: 'Earlier',
          passages: [],
        }),
      ),
    ).toMatchObject({ message: 'Earlier', passages: [] });
  } finally {
    await current.close();
  }
});

test('chat API validates document scope and forwards automatic context and selection tools to the model', async () => {
  const previous = {
    base: process.env.AI_BASE_URL,
    key: process.env.AI_API_KEY,
    token: process.env.UPSTREAM_TOKEN,
    auth: process.env.AUTH_MODE,
  };
  const captured = Promise.withResolvers<Record<string, unknown>>();
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      captured.resolve((await request.json()) as Record<string, unknown>);
      const chunk = {
        id: 'chat-context',
        object: 'chat.completion.chunk',
        created: 1,
        model: 'test',
        choices: [
          {
            index: 0,
            delta: { role: 'assistant', content: 'I can see the selection.' },
            finish_reason: 'stop',
          },
        ],
      };
      return new Response(
        `data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`,
        { headers: { 'content-type': 'text/event-stream' } },
      );
    },
  });
  process.env.AI_BASE_URL = `http://127.0.0.1:${server.port}/v1`;
  process.env.AI_API_KEY = 'test-key';
  process.env.UPSTREAM_TOKEN = 'context-test';
  process.env.AUTH_MODE = 'upstream';
  const runtime = createRuntime(':memory:');
  const document = runtime.store.createDocument();
  const connection = await runtime.sync.openDocument(document.id, 1);
  const binding = bindDocument(connection.document!);
  try {
    const configuration = readProviderConfiguration(runtime.store);
    configuration.value.providers[0]!.protocol = 'chat';
    configuration.value.tasks.chat.model = 'gpt-4.1';
    runtime.store.db
      .update(settings)
      .set({ value: JSON.stringify(configuration.value) })
      .where(eq(settings.key, 'ai-providers'))
      .run();
    const conversationId = crypto.randomUUID();
    runtime.store.db
      .insert(conversations)
      .values({
        id: conversationId,
        documentId: document.id,
        title: 'Chat',
        createdAt: Date.now(),
      })
      .run();
    binding.editor.tf.insertText('Before. Selected words. After.', {
      at: { path: [0, 0], offset: 0 },
    });
    binding.editor.tf.select({
      anchor: { path: [0, 0], offset: 8 },
      focus: { path: [0, 0], offset: 23 },
    });
    binding.editor.tf.wrapNodes(
      {
        type: 'a',
        url: 'https://github.com/example/research-source',
        children: [],
      },
      { at: binding.editor.selection!, split: true },
    );
    const context = captureChatEditorContext(binding.editor, document.id, 1)!;
    const send = (editorContext: unknown) =>
      runtime.api(
        new Request(
          `https://writing.example/api/conversations/${conversationId}`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              origin: 'https://writing.example',
              'x-schreibtisch-gate': 'context-test',
            },
            body: JSON.stringify({
              message: 'Make this clearer here',
              passages: [context.passage],
              editorContext,
            }),
          },
        ),
      );
    expect(
      (await send({ ...context, documentId: 'another-document' })).status,
    ).toBe(400);
    expect((await send({ ...context, generation: 2 })).status).toBe(400);
    expect(
      (
        await send({
          ...context,
          passage: { ...context.passage, documentId: 'another-document' },
        })
      ).status,
    ).toBe(400);
    expect((await send({ ...context, before: 'x'.repeat(1601) })).status).toBe(
      400,
    );
    expect(runtime.store.db.select().from(runs).all()).toHaveLength(0);
    expect((await send(context)).status).toBe(202);
    const timeout = setTimeout(
      () => captured.reject(new Error('Model request timed out')),
      3000,
    );
    let request: Record<string, unknown>;
    try {
      request = await captured.promise;
    } finally {
      clearTimeout(timeout);
    }
    const serialized = JSON.stringify(request);
    expect(serialized).toContain('Selected words.');
    expect(serialized).toContain(
      'Editor context captured when this message was sent',
    );
    expect(serialized).toContain(context.passage!.id);
    expect(serialized).toContain('https://github.com/example/research-source');
    expect(serialized).toContain('Link and embed destinations');
    expect(serialized).toContain('readPassage');
    expect(serialized).toContain('editPassage');
    expect(
      decodeChatMessage(runtime.store.db.select().from(runs).get()!.input)
        .editorContext,
    ).toEqual(context);
    expect(
      decodeChatMessage(runtime.store.db.select().from(runs).get()!.input)
        .passages[0]?.resources?.items[0]?.url,
    ).toBe('https://github.com/example/research-source');
  } finally {
    binding.disconnect();
    await connection.disconnect();
    await runtime.close();
    server.stop(true);
    for (const [name, value] of Object.entries({
      AI_BASE_URL: previous.base,
      AI_API_KEY: previous.key,
      UPSTREAM_TOKEN: previous.token,
      AUTH_MODE: previous.auth,
    })) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});
