import { expect, test } from 'bun:test';
import { openStore } from '../src/server/store';
import { createCollaboration } from '../src/server/documents';
import { createUndoTools } from '../src/server/ai-undo';
import { bindDocument } from '../src/modules/documents/binding';
import { fingerprint } from '../src/modules/documents/schema';
import { captureChatPassage } from '../src/modules/documents/chat-passage';

const options = (toolCallId: string = crypto.randomUUID()) => ({
  toolCallId,
  messages: [],
  context: {},
});
function setup() {
  const store = openStore(':memory:');
  const document = store.createDocument();
  const sync = createCollaboration(store);
  let generation = 1;
  let stopped = false;
  const tools = createUndoTools({
    sync,
    documentId: document.id,
    runId: 'undo-run',
    generation: () => generation,
    assertCurrent: () => {
      if (stopped) throw new Error('Run stopped');
      if (store.getDocument(document.id).generation !== generation)
        throw new Error('Document changed');
    },
  });
  return {
    store,
    document,
    sync,
    tools,
    nextGeneration: () => {
      generation++;
    },
    stop: () => {
      stopped = true;
    },
    edit: (markdown: string) =>
      sync.edit({
        id: document.id,
        generation,
        markdown,
        mode: 'append',
        operationId: crypto.randomUUID(),
      }),
    read: () => sync.read(document.id, generation),
    move: (
      action: 'undo' | 'redo',
      operationId: string = crypto.randomUUID(),
    ) =>
      sync.changeHistory({ id: document.id, generation, action, operationId }),
    close: async () => {
      await sync.close();
      store.close();
    },
  };
}

test('shared undo/redo reverses separate rich agent edits without a browser or changing metadata', async () => {
  const context = setup();
  try {
    const initial = await context.read();
    expect(
      await context.sync.readUndoHistory(context.document.id, 1),
    ).toMatchObject({ undo: [], redo: [] });
    await context.edit('First **bold** paragraph.');
    const first = await context.read();
    await context.edit(
      '[Guide](https://example.com)\n\n![Diagram](/api/assets/image.png)',
    );
    const second = await context.read();
    expect(
      (await context.sync.readUndoHistory(context.document.id, 1)).undo,
    ).toHaveLength(2);
    expect(await context.move('undo')).toMatchObject({ status: 'applied' });
    expect((await context.read()).blocks).toEqual(first.blocks);
    expect(await context.move('undo')).toMatchObject({ status: 'applied' });
    expect((await context.read()).blocks).toEqual(initial.blocks);
    expect(await context.move('undo')).toMatchObject({ status: 'empty' });
    await context.move('redo');
    await context.move('redo');
    expect((await context.read()).blocks).toEqual(second.blocks);
    expect(context.store.getDocument(context.document.id).title).toBe(
      context.document.title,
    );
    expect(context.store.getDocument(context.document.id).generation).toBe(1);
  } finally {
    await context.close();
  }
});

test('human and agent edits share chronological undo, and new writing clears redo', async () => {
  const context = setup();
  const connection = await context.sync.openDocument(context.document.id, 1);
  const binding = bindDocument(connection.document!);
  try {
    binding.editor.tf.insertText('Author', { at: { path: [0, 0], offset: 0 } });
    binding.flush();
    await context.edit('Agent paragraph');
    binding.editor.tf.insertText(' new', { at: { path: [0, 0], offset: 6 } });
    binding.flush();
    await context.move('undo');
    expect((await context.read()).markdown).toContain('Author');
    expect((await context.read()).markdown).not.toContain('Author new');
    expect((await context.read()).markdown).toContain('Agent paragraph');
    await context.move('undo');
    expect((await context.read()).markdown).not.toContain('Agent paragraph');
    binding.editor.tf.insertText(' changed', {
      at: { path: [0, 0], offset: 6 },
    });
    binding.flush();
    expect(await context.move('redo')).toMatchObject({ status: 'empty' });
    expect((await context.read()).markdown).toContain('Author changed');
  } finally {
    binding.disconnect();
    await connection.disconnect();
    await context.close();
  }
});

test('retries are idempotent and inspected revisions reject concurrent changes', async () => {
  const context = setup();
  try {
    await context.edit('First');
    await context.edit('Second');
    const revision = (
      await context.sync.readUndoHistory(context.document.id, 1)
    ).revision;
    await context.edit('Third');
    expect(
      await context.sync.changeHistory({
        id: context.document.id,
        generation: 1,
        action: 'undo',
        operationId: 'stale',
        expectedRevision: revision,
      }),
    ).toMatchObject({ status: 'conflict' });
    expect((await context.read()).markdown).toContain('Third');
    await context.move('undo', 'retry');
    expect(await context.move('undo', 'retry')).toMatchObject({
      status: 'applied',
      duplicate: true,
    });
    expect((await context.read()).markdown).toContain('Second');
    expect((await context.read()).markdown).not.toContain('Third');
    await expect(context.move('redo', 'retry')).rejects.toThrow('already used');
  } finally {
    await context.close();
  }
});

test('agent undo tools require inspection, refuse stale work, deduplicate and follow generations', async () => {
  const context = setup();
  const { tools } = context;
  try {
    await context.edit('Keep');
    await expect(tools.undoDocument.execute!({}, options())).rejects.toThrow(
      'readUndoHistory',
    );
    await tools.readUndoHistory.execute!({}, options());
    await context.edit('Undo me');
    expect(await tools.undoDocument.execute!({}, options())).toMatchObject({
      status: 'conflict',
    });
    await tools.readUndoHistory.execute!({}, options());
    const call = options('undo-once');
    expect(await tools.undoDocument.execute!({}, call)).toMatchObject({
      status: 'applied',
    });
    expect(await tools.undoDocument.execute!({}, call)).toMatchObject({
      status: 'applied',
      duplicate: true,
    });
    expect((await context.read()).markdown).toContain('Keep');
    await tools.readUndoHistory.execute!({}, options());
    expect(await tools.redoDocument.execute!({}, options())).toMatchObject({
      status: 'applied',
    });
    const version = context.store.listVersions(context.document.id)[0]!;
    await context.sync.restore(context.document.id, version.id, 1);
    context.nextGeneration();
    await expect(tools.undoDocument.execute!({}, options())).rejects.toThrow(
      'readUndoHistory',
    );
    expect(await tools.readUndoHistory.execute!({}, options())).toMatchObject({
      undo: [],
      redo: [],
    });
    await expect(
      context.sync.changeHistory({
        id: context.document.id,
        generation: 1,
        action: 'undo',
        operationId: 'old-room',
      }),
    ).rejects.toThrow();
    context.stop();
    await expect(tools.readUndoHistory.execute!({}, options())).rejects.toThrow(
      'Run stopped',
    );
  } finally {
    await context.close();
  }
});

test('passage replacement and block replacement each undo as one rich edit', async () => {
  const context = setup();
  try {
    await context.edit('Keep this paragraph.');
    const before = await context.read();
    const block = before.blocks.at(-1)!;
    await context.sync.edit({
      id: context.document.id,
      generation: 1,
      operationId: 'replace',
      mode: 'replace',
      blockId: String(block.id),
      expectedFingerprint: fingerprint(block),
      markdown: '## Heading\n\n[Link](https://example.com)',
    });
    await context.move('undo');
    expect((await context.read()).blocks).toEqual(before.blocks);
    await context.move('redo');
    expect((await context.read()).markdown).toContain('## Heading');
    await context.move('undo');
    const connection = await context.sync.openDocument(context.document.id, 1);
    const binding = bindDocument(connection.document!);
    try {
      const passage = captureChatPassage(
        binding.editor,
        context.document.id,
        1,
        {
          anchor: { path: [before.blocks.length - 1, 0], offset: 5 },
          focus: { path: [before.blocks.length - 1, 0], offset: 9 },
        },
      );
      await context.sync.editPassage(passage, '**that**', 'passage');
      expect((await context.read()).markdown).toContain(
        'Keep **that** paragraph.',
      );
      await context.move('undo');
      expect((await context.read()).blocks).toEqual(before.blocks);
    } finally {
      binding.disconnect();
      await connection.disconnect();
    }
  } finally {
    await context.close();
  }
});
