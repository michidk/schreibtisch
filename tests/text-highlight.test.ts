import { expect, mock, spyOn, test } from 'bun:test';
import { type Value } from 'platejs';
import { eq } from 'drizzle-orm';
import { createAI } from '../src/server/ai';
import { readProviderConfiguration } from '../src/server/ai-providers';
import {
  conversations,
  messages,
  runs,
  settings,
} from '../src/server/db/schema';
import { bindDocument } from '../src/modules/documents/binding';
import { resolveChatPassage } from '../src/modules/documents/chat-passage';
import { createDocumentEditor } from '../src/modules/documents/schema';
import {
  createTemporaryHighlight,
  createTextHighlightReceiver,
  highlightTextInputSchema,
  locateHighlightText,
  readTextHighlight,
  scrollToTextHighlight,
} from '../src/modules/documents/text-highlight';
import { createCollaboration } from '../src/server/documents';
import { openStore } from '../src/server/store';

async function fixture() {
  const store = openStore(':memory:');
  const document = store.createDocument();
  const sync = createCollaboration(store);
  const connection = await sync.openDocument(document.id, 1);
  const binding = bindDocument(connection.document!);
  binding.editor.tf.insertNodes(
    [
      {
        type: 'p',
        id: 'first',
        children: [
          { text: 'Before. ' },
          { text: 'Selected', bold: true },
          { text: ' words. After.' },
        ],
      },
      { type: 'p', id: 'second', children: [{ text: 'Other words.' }] },
    ],
    { at: [0] },
  );
  binding.editor.tf.removeNodes({ at: [2] });
  binding.flush();
  sync.commit(connection.document!);
  return {
    document,
    editor: binding.editor,
    sync,
    store,
    flush: binding.flush,
    async close() {
      binding.disconnect();
      await connection.disconnect();
      await sync.close();
      store.close();
    },
  };
}

test('locates exact text across formatting and links without changing the document or caret', () => {
  const editor = createDocumentEditor([
    {
      type: 'p',
      id: 'paragraph',
      children: [
        { text: 'A ' },
        { text: 'bold', bold: true },
        { text: ' ' },
        { type: 'a', url: 'https://example.com', children: [{ text: 'link' }] },
        { text: '.' },
      ],
    },
  ]);
  editor.tf.select({ path: [0, 0], offset: 1 });
  const before = JSON.stringify(editor.children);
  const selection = structuredClone(editor.selection);
  const [range] = locateHighlightText(editor, [{ text: 'bold link' }]);
  expect(editor.api.string(range!)).toBe('bold link');
  expect(JSON.stringify(editor.children)).toBe(before);
  expect(editor.selection).toEqual(selection);
});

test('ambiguous, overlapping, invented, cross-paragraph, and hidden image text are rejected', () => {
  const editor = createDocumentEditor([
    { type: 'p', id: 'first', children: [{ text: 'Same Same. aaa' }] },
    { type: 'p', id: 'second', children: [{ text: 'Same' }] },
    { type: 'p', children: [{ text: 'One' }] },
    { type: 'p', children: [{ text: 'Two' }] },
    { type: 'img', url: '/test.png', children: [{ text: 'Hidden' }] },
  ] as Value);
  expect(() => locateHighlightText(editor, [{ text: 'Same' }])).toThrow(
    'more than once',
  );
  expect(() => locateHighlightText(editor, [{ text: 'aa' }])).toThrow(
    'more than once',
  );
  expect(() => locateHighlightText(editor, [{ text: 'Invented' }])).toThrow(
    'not found',
  );
  expect(() => locateHighlightText(editor, [{ text: 'OneTwo' }])).toThrow(
    'not found',
  );
  expect(() => locateHighlightText(editor, [{ text: 'Hidden' }])).toThrow(
    'not found',
  );
  const [range] = locateHighlightText(editor, [
    { text: 'Same', blockId: 'second' },
  ]);
  expect(range!.anchor.path).toEqual([1, 0]);
  expect(() =>
    locateHighlightText(editor, [{ text: 'Same', blockId: 'first' }]),
  ).toThrow('more than once');
});

test('nested paragraphs can be scoped using the top-level block ID from readDocument', () => {
  const editor = createDocumentEditor([
    {
      type: 'blockquote',
      id: 'quote',
      children: [{ type: 'p', children: [{ text: 'Find me' }] }],
    },
    { type: 'p', id: 'other', children: [{ text: 'Find me' }] },
  ]);
  const [range] = locateHighlightText(editor, [
    { text: 'Find me', blockId: 'quote' },
  ]);
  expect(range!.anchor.path).toEqual([0, 0, 0]);
});

test('server highlight references resolve across formatted leaves, are read-only, and follow surrounding edits', async () => {
  const current = await fixture();
  try {
    const before = await current.sync.read(current.document.id, 1);
    const highlight = await current.sync.highlightText(current.document.id, 1, [
      { text: 'Selected words.' },
      { text: 'Other words.' },
    ]);
    expect(highlight.passages).toHaveLength(2);
    expect(
      current.editor.api.string(
        resolveChatPassage(current.editor, highlight.passages[0]!),
      ),
    ).toBe('Selected words.');
    expect((await current.sync.read(current.document.id, 1)).markdown).toBe(
      before.markdown,
    );
    expect((await current.sync.read(current.document.id, 1)).revision).toBe(
      before.revision,
    );
    current.editor.tf.insertText('New intro. ', {
      at: { path: [0, 0], offset: 0 },
    });
    current.flush();
    expect(
      current.editor.api.string(
        resolveChatPassage(current.editor, highlight.passages[0]!),
      ),
    ).toBe('Selected words.');
    await expect(
      current.sync.highlightText(current.document.id, 2, [
        { text: 'Selected words.' },
      ]),
    ).rejects.toThrow('changed');
    await expect(
      current.sync.highlightText(current.document.id, 1, [
        { text: 'No match' },
      ]),
    ).rejects.toThrow('not found');
  } finally {
    await current.close();
  }
});

test('temporary decorations do not modify saved content or selection, disappear for changed text, and release ranges', async () => {
  const current = await fixture();
  const counts: number[] = [];
  const highlights = createTemporaryHighlight(current.editor, {
    documentId: current.document.id,
    generation: 1,
    onChange: (count) => counts.push(count),
  });
  try {
    const highlight = await current.sync.highlightText(current.document.id, 1, [
      { text: 'Selected words.' },
    ]);
    current.editor.tf.select({ path: [1, 0], offset: 2 });
    const selection = structuredClone(current.editor.selection);
    const before = JSON.stringify(current.editor.children);
    const refs = current.editor.api.rangeRefs().size;
    const range = highlights.show(highlight);
    expect(current.editor.api.string(range)).toBe('Selected words.');
    expect(
      highlights.decorations(current.editor.api.node([0, 1])!),
    ).toHaveLength(1);
    expect(
      highlights.decorations(current.editor.api.node([0, 2])!),
    ).toHaveLength(1);
    expect(
      highlights.decorations(current.editor.api.node([1, 0])!),
    ).toHaveLength(0);
    expect(current.editor.api.rangeRefs().size).toBe(refs + 1);
    expect(JSON.stringify(current.editor.children)).toBe(before);
    expect(current.editor.selection).toEqual(selection);
    current.editor.tf.insertText('Changed ', {
      at: { path: [0, 1], offset: 2 },
    });
    expect(
      highlights.decorations(current.editor.api.node([0, 1])!),
    ).toHaveLength(0);
    expect(() => highlights.show(highlight)).toThrow('changed');
    highlights.clear();
    expect(current.editor.api.rangeRefs().size).toBe(refs);
    expect(counts).toEqual([1, 0]);
  } finally {
    highlights.dispose();
    await current.close();
  }
});

test('new highlights replace old ones, reject foreign documents and generations, and expire', async () => {
  const current = await fixture();
  const counts: number[] = [];
  const highlights = createTemporaryHighlight(current.editor, {
    documentId: current.document.id,
    generation: 1,
    onChange: (count) => counts.push(count),
    durationMs: 20,
  });
  try {
    const first = await current.sync.highlightText(current.document.id, 1, [
      { text: 'Selected words.' },
    ]);
    const second = await current.sync.highlightText(current.document.id, 1, [
      { text: 'Other words.' },
    ]);
    const refs = current.editor.api.rangeRefs().size;
    highlights.show(first);
    highlights.show(second);
    expect(current.editor.api.rangeRefs().size).toBe(refs + 1);
    expect(
      highlights.decorations(current.editor.api.node([0, 1])!),
    ).toHaveLength(0);
    expect(
      highlights.decorations(current.editor.api.node([1, 0])!),
    ).toHaveLength(1);
    expect(() =>
      highlights.show({ ...second, documentId: 'different' }),
    ).toThrow('another document');
    expect(() => highlights.show({ ...second, generation: 2 })).toThrow(
      'another document',
    );
    expect(() =>
      highlights.show({
        ...second,
        passages: [{ ...second.passages[0]!, generation: 2 }],
      }),
    ).toThrow('another document');
    await Bun.sleep(60);
    expect(
      highlights.decorations(current.editor.api.node([1, 0])!),
    ).toHaveLength(0);
    expect(current.editor.api.rangeRefs().size).toBe(refs);
    expect(counts).toEqual([1, 1, 0]);
    highlights.show(first);
    highlights.dispose();
    expect(current.editor.api.rangeRefs().size).toBe(refs);
  } finally {
    highlights.dispose();
    await current.close();
  }
});

test('scrolling centers the first range, respects reduced motion, and never selects or focuses it', async () => {
  const current = await fixture();
  try {
    const [range] = locateHighlightText(current.editor, [
      { text: 'Selected words.' },
    ]);
    const selection = structuredClone(current.editor.selection);
    const scroll = mock(() => {});
    const dom = spyOn(current.editor.api, 'toDOMRange').mockReturnValue({
      startContainer: { parentElement: { scrollIntoView: scroll } },
    } as unknown as Range);
    scrollToTextHighlight(current.editor, range!, false);
    expect(scroll).toHaveBeenLastCalledWith({
      block: 'center',
      inline: 'nearest',
      behavior: 'smooth',
    });
    scrollToTextHighlight(current.editor, range!, true);
    expect(scroll).toHaveBeenLastCalledWith({
      block: 'center',
      inline: 'nearest',
      behavior: 'instant',
    });
    expect(current.editor.selection).toEqual(selection);
    dom.mockRestore();
  } finally {
    await current.close();
  }
});

test('only new highlight tool results for the active request are automatically shown once; history can be replayed manually', async () => {
  const current = await fixture();
  try {
    const highlight = await current.sync.highlightText(current.document.id, 1, [
      { text: 'Selected words.' },
    ]);
    const content = JSON.stringify({
      name: 'highlightText',
      result: highlight,
    });
    const receiver = createTextHighlightReceiver();
    const old = { id: 'old', role: 'tool', createdAt: 1, content };
    const latest = { id: 'latest', role: 'tool', createdAt: 20, content };
    expect(receiver.receive('chat', [old])).toBeNull();
    receiver.arm('chat', 10);
    expect(receiver.receive('chat', [old])).toBeNull();
    expect(receiver.receive('another-chat', [latest])).toBeNull();
    expect(receiver.receive('chat', [old, latest])).toEqual(highlight);
    expect(receiver.receive('chat', [old, latest])).toBeNull();
    expect(
      receiver.receive('chat', [
        latest,
        { ...latest, id: 'next', createdAt: 30 },
      ]),
    ).toEqual(highlight);
    receiver.reset();
    expect(receiver.receive('chat', [latest])).toBeNull();
    expect(readTextHighlight(content)).toEqual(highlight);
    expect(readTextHighlight('not json')).toBeNull();
    expect(
      readTextHighlight(
        JSON.stringify({ name: 'otherTool', result: highlight }),
      ),
    ).toBeNull();
    expect(
      readTextHighlight(
        JSON.stringify({
          name: 'highlightText',
          result: { ...highlight, passages: [] },
        }),
      ),
    ).toBeNull();
  } finally {
    await current.close();
  }
});

test('highlight tool input is bounded and rejects empty or whitespace-only targets', () => {
  expect(
    highlightTextInputSchema.safeParse({
      targets: [{ text: 'Something', blockId: 'block' }],
    }).success,
  ).toBe(true);
  for (const targets of [
    [],
    [{ text: '' }],
    [{ text: '   ' }],
    [{ text: 'x'.repeat(10001) }],
    Array.from({ length: 6 }, () => ({ text: 'Something' })),
  ]) {
    expect(highlightTextInputSchema.safeParse({ targets }).success).toBe(false);
  }
});

test('the chat agent can invoke highlightText and persist a replayable result without editing the document', async () => {
  const previous = {
    base: process.env.AI_BASE_URL,
    key: process.env.AI_API_KEY,
  };
  const requests: Record<string, unknown>[] = [];
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      const body = (await request.json()) as { messages: { role: string }[] };
      requests.push(body);
      const called = body.messages.some((message) => message.role === 'tool');
      const chunk = {
        id: 'highlight-response',
        object: 'chat.completion.chunk',
        created: 1,
        model: 'gpt-4.1',
        choices: [
          {
            index: 0,
            delta: called
              ? { role: 'assistant', content: 'Here is the passage.' }
              : {
                  role: 'assistant',
                  tool_calls: [
                    {
                      index: 0,
                      id: 'highlight-call',
                      type: 'function',
                      function: {
                        name: 'highlightText',
                        arguments: JSON.stringify({
                          targets: [{ text: 'Selected words.' }],
                        }),
                      },
                    },
                  ],
                },
            finish_reason: called ? 'stop' : 'tool_calls',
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
  const current = await fixture();
  const configuration = readProviderConfiguration(current.store);
  configuration.value.providers[0]!.protocol = 'chat';
  configuration.value.tasks.chat.model = 'gpt-4.1';
  current.store.db
    .update(settings)
    .set({ value: JSON.stringify(configuration.value) })
    .where(eq(settings.key, 'ai-providers'))
    .run();
  const ai = createAI(current.store, current.sync, '/tmp');
  try {
    const conversationId = crypto.randomUUID();
    current.store.db
      .insert(conversations)
      .values({
        id: conversationId,
        documentId: current.document.id,
        title: 'Find a passage',
        createdAt: Date.now(),
      })
      .run();
    const before = await current.sync.read(current.document.id, 1);
    const run = ai.enqueue(conversationId, 'Where are the selected words?');
    const deadline = Date.now() + 3000;
    let result = current.store.db
      .select()
      .from(runs)
      .where(eq(runs.id, run.id))
      .get()!;
    while (result.status === 'running' || result.status === 'queued') {
      if (Date.now() > deadline)
        throw new Error('Highlight chat run timed out');
      await Bun.sleep(5);
      result = current.store.db
        .select()
        .from(runs)
        .where(eq(runs.id, run.id))
        .get()!;
    }
    expect(result.status).toBe('completed');
    expect(result.output).toBe('Here is the passage.');
    expect(requests).toHaveLength(2);
    expect(JSON.stringify(requests[0])).toContain('highlightText');
    const tool = current.store.db
      .select()
      .from(messages)
      .where(eq(messages.role, 'tool'))
      .get()!;
    const highlight = readTextHighlight(tool.content)!;
    expect(highlight.documentId).toBe(current.document.id);
    expect(highlight.passages[0]?.text).toBe('Selected words.');
    expect(
      current.editor.api.string(
        resolveChatPassage(current.editor, highlight.passages[0]!),
      ),
    ).toBe('Selected words.');
    const after = await current.sync.read(current.document.id, 1);
    expect(after.markdown).toBe(before.markdown);
    expect(after.revision).toBe(before.revision);
  } finally {
    await ai.close();
    await current.close();
    server.stop(true);
    if (previous.base === undefined) delete process.env.AI_BASE_URL;
    else process.env.AI_BASE_URL = previous.base;
    if (previous.key === undefined) delete process.env.AI_API_KEY;
    else process.env.AI_API_KEY = previous.key;
  }
});
