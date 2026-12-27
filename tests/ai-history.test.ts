import { expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { createHistoryTools } from '../src/server/ai-history';
import { createCollaboration } from '../src/server/documents';
import { openStore } from '../src/server/store';
import { conversations, runs } from '../src/server/db/schema';
import { readVersion } from '../src/server/document-history';
import { saveProperties } from '../src/server/metadata-definitions';
import {
  toMarkdown,
  createDocumentEditor,
} from '../src/modules/documents/schema';

const options = { toolCallId: 'history-call', messages: [], context: {} };

function setup() {
  const store = openStore(':memory:');
  const document = store.createDocument();
  const sync = createCollaboration(store);
  let generation = document.generation;
  let stopped = false;
  const conversationId = crypto.randomUUID();
  store.db
    .insert(conversations)
    .values({
      id: conversationId,
      documentId: document.id,
      title: 'History',
      createdAt: 123,
    })
    .run();
  const runId = crypto.randomUUID();
  const otherRunId = crypto.randomUUID();
  for (const id of [runId, otherRunId])
    store.db
      .insert(runs)
      .values({
        id,
        conversationId,
        documentId: document.id,
        generation,
        status: 'running',
        input: 'Restore a version',
        createdAt: 123,
        updatedAt: 123,
      })
      .run();
  const tools = createHistoryTools({
    store,
    sync,
    documentId: document.id,
    runId,
    generation: () => generation,
    assertCurrent: () => {
      const current = store.getDocument(document.id);
      if (stopped) throw new Error('Run stopped');
      if (current.generation !== generation || current.archived)
        throw new Error('Document changed or archived');
    },
    onRestored: (next) => {
      generation = next;
    },
  });
  return {
    store,
    sync,
    document,
    tools,
    runId,
    otherRunId,
    stop: () => {
      stopped = true;
    },
    edit: (markdown: string) =>
      sync.edit({
        id: document.id,
        generation,
        operationId: crypto.randomUUID(),
        mode: 'append',
        markdown,
      }),
    close: async () => {
      await sync.close();
      store.close();
    },
  };
}

test('agent history tools paginate snapshots and read only their own document', async () => {
  const context = setup();
  const { store, document, tools } = context;
  try {
    await context.edit('First paragraph.');
    await context.edit('Second paragraph.');
    const listed = await tools.listVersions.execute!(
      { limit: 1, offset: 0 },
      options,
    );
    if (!('versions' in listed)) throw new Error('Expected a snapshot list');
    expect(listed.versions).toHaveLength(1);
    expect(listed.nextOffset).toBe(1);
    const second = await tools.listVersions.execute!(
      { limit: 1, offset: 1 },
      options,
    );
    if (!('versions' in second)) throw new Error('Expected a snapshot list');
    expect(second.versions[0]!.id).not.toBe(listed.versions[0]!.id);
    const detail = await tools.readVersion.execute!(
      { versionId: listed.versions[0]!.id },
      options,
    );
    if (!('markdown' in detail)) throw new Error('Expected snapshot content');
    expect(detail.markdown).toContain('Second paragraph.');
    expect(detail.previous).not.toBeNull();
    expect(store.getDocument(document.id).generation).toBe(1);
    const foreign = store.createDocument();
    const foreignVersion = store.listVersions(foreign.id)[0]!;
    await expect(
      tools.readVersion.execute!({ versionId: foreignVersion.id }, options),
    ).rejects.toThrow('Version not found');
    await expect(
      tools.restoreVersion.execute!({ versionId: foreignVersion.id }, options),
    ).rejects.toThrow();
    await expect(
      tools.restoreVersion.execute!(
        { versionId: second.versions[0]!.id },
        options,
      ),
    ).rejects.toThrow('Read');
    context.stop();
    await expect(
      tools.listVersions.execute!({ limit: 20, offset: 0 }, options),
    ).rejects.toThrow('Run stopped');
  } finally {
    await context.close();
  }
});

test('agent restoration checkpoints live content and preserves only its own run', async () => {
  const context = setup();
  const { store, sync, document, tools, runId, otherRunId } = context;
  try {
    saveProperties(store, null, {
      revision: 1,
      fields: [{ key: 'summary', description: '', type: 'text' }],
    });
    const updated = store.updateDocument(document.id, document.revision, {
      title: 'Keep my title',
      metadata: { summary: { type: 'text', value: 'Keep my metadata' } },
    });
    const note = store.createNote(document.id, {
      id: crypto.randomUUID(),
      title: 'Keep my note',
      body: 'Notes stay outside restored content.',
    });
    await context.edit('Keep this version.');
    const target = store.listVersions(document.id)[0]!;
    await context.edit('New writing to checkpoint before restoration.');
    const connection = await sync.openDocument(document.id, 1);
    const { bindDocument } = await import('../src/modules/documents/binding');
    const binding = bindDocument(connection.document!);
    binding.editor.tf.insertText('Uncommitted live typing. ', {
      at: { path: [0, 0], offset: 0 },
    });
    binding.flush();
    binding.disconnect();
    await connection.disconnect();
    await tools.readVersion.execute!({ versionId: target.id }, options);
    const restored = await tools.restoreVersion.execute!(
      { versionId: target.id },
      options,
    );
    expect(restored).toMatchObject({
      status: 'restored',
      generation: 2,
      versionId: target.id,
    });
    expect(
      await tools.restoreVersion.execute!({ versionId: target.id }, options),
    ).toEqual(restored);
    expect(store.getDocument(document.id).generation).toBe(2);
    expect(store.getDocument(document.id)).toMatchObject({
      title: updated.title,
      metadata: updated.metadata,
    });
    expect(store.getDocument(document.id).notes).toContainEqual(note);
    const live = await sync.read(document.id, 2);
    expect(live.markdown).toContain('Keep this version.');
    expect(live.markdown).not.toContain('New writing');
    expect(live.markdown).not.toContain('Uncommitted');
    const checkpoint = store
      .listVersions(document.id)
      .find((version) => version.reason === 'Before restore')!;
    expect(readVersion(store, document.id, checkpoint.id).markdown).toContain(
      'Uncommitted live typing.',
    );
    expect(readVersion(store, document.id, checkpoint.id).markdown).toContain(
      'New writing',
    );
    expect(
      store.db.select().from(runs).where(eq(runs.id, runId)).get(),
    ).toMatchObject({ generation: 2, status: 'running' });
    expect(
      store.db.select().from(runs).where(eq(runs.id, otherRunId)).get(),
    ).toMatchObject({ generation: 1, status: 'interrupted' });
    await context.edit('A follow-up edit after restore.');
    expect(
      toMarkdown(createDocumentEditor(store.readBody(document.id))),
    ).toContain('A follow-up edit after restore.');
    await tools.listVersions.execute!({ limit: 20, offset: 0 }, options);
  } finally {
    await context.close();
  }
});

test('history tools reject stale generations after an external restore', async () => {
  const context = setup();
  try {
    const target = context.store.listVersions(context.document.id)[0]!;
    await context.tools.readVersion.execute!({ versionId: target.id }, options);
    await context.sync.restore(context.document.id, target.id, 1);
    await expect(
      context.tools.restoreVersion.execute!({ versionId: target.id }, options),
    ).rejects.toThrow('Document changed');
    await expect(
      context.tools.listVersions.execute!({ limit: 20, offset: 0 }, options),
    ).rejects.toThrow('Document changed');
  } finally {
    await context.close();
  }
});

test('a stopped restoring run cannot be revived by the history tool', async () => {
  const context = setup();
  try {
    const target = context.store.listVersions(context.document.id)[0]!;
    await context.tools.readVersion.execute!({ versionId: target.id }, options);
    context.store.db
      .update(runs)
      .set({ status: 'cancelled' })
      .where(eq(runs.id, context.runId))
      .run();
    await expect(
      context.tools.restoreVersion.execute!({ versionId: target.id }, options),
    ).rejects.toThrow('Restoring run is no longer active');
    expect(context.store.getDocument(context.document.id).generation).toBe(1);
    expect(context.store.listVersions(context.document.id)).toHaveLength(1);
  } finally {
    await context.close();
  }
});
