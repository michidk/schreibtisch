import { test, expect } from 'bun:test';
import { openStore } from '../../src/server/store';
import { createCollaboration } from '../../src/server/documents';
import { fingerprint } from '../../src/modules/documents/schema';
import { bindDocument } from '../../src/modules/documents/binding';
import { slateNodesToInsertDelta, YjsEditor } from '@slate-yjs/core';
import * as Y from 'yjs';
import { eq } from 'drizzle-orm';
import { documents } from '../../src/server/db/schema';

test('block fingerprints ignore object key order but detect content changes', () => {
  const block = {
    type: 'p',
    children: [{ text: 'Paragraph.', bold: true }],
    id: 'paragraph',
  };
  expect(fingerprint(block)).toBe(
    fingerprint({
      id: 'paragraph',
      type: 'p',
      children: [{ bold: true, text: 'Paragraph.' }],
    }),
  );
  expect(fingerprint(block)).not.toBe(
    fingerprint({ ...block, children: [{ text: 'Changed.', bold: true }] }),
  );
  expect(fingerprint(block)).not.toBe(
    fingerprint({ ...block, children: [{ text: 'Paragraph.' }] }),
  );
});

test('AI reads persist missing block IDs before returning safe edit targets', async () => {
  const store = openStore(':memory:');
  const document = store.createDocument();
  const legacy = new Y.Doc();
  const blocks = [
    { type: 'p', children: [{ text: 'First paragraph.', bold: true }] },
    { type: 'p', children: [{ text: 'Second paragraph.' }] },
    {
      type: 'img',
      id: 'existing-image',
      url: '/image.png',
      children: [{ text: '' }],
    },
  ];
  legacy.get('content', Y.XmlText).applyDelta(slateNodesToInsertDelta(blocks));
  store.db
    .update(documents)
    .set({ state: Buffer.from(Y.encodeStateAsUpdate(legacy)) })
    .where(eq(documents.id, document.id))
    .run();
  legacy.destroy();
  let sync = createCollaboration(store);
  try {
    const first = await sync.read(document.id, 1);
    expect(first.blocks.every((block) => typeof block.id === 'string')).toBe(
      true,
    );
    expect(new Set(first.blocks.map((block) => block.id)).size).toBe(3);
    expect(first.blocks.map(({ id, ...block }) => block)).toEqual(
      blocks.map(({ id, ...block }) => block),
    );
    expect(first.blocks[2]!.id).toBe('existing-image');
    expect(store.readBody(document.id)).toEqual(first.blocks);
    await sync.close();
    sync = createCollaboration(store);
    const second = await sync.read(document.id, 1);
    expect(second.blocks).toEqual(first.blocks);
    expect(second.revision).toBe(first.revision);
    expect(
      await sync.edit({
        id: document.id,
        generation: 1,
        operationId: 'repair-and-replace',
        mode: 'replace',
        blockId: first.blocks[0]!.id as string,
        expectedFingerprint: fingerprint(first.blocks[0]),
        markdown: 'Corrected first paragraph.',
      }),
    ).toMatchObject({ status: 'applied' });
    const updated = await sync.read(document.id, 1);
    expect(updated.markdown).toContain('Corrected first paragraph.');
    expect(updated.blocks.slice(1)).toEqual(first.blocks.slice(1));
  } finally {
    await sync.close();
    store.close();
  }
});

test('AI reads repair IDs removed by a connected client and synchronize them back', async () => {
  const store = openStore(':memory:');
  const document = store.createDocument();
  const sync = createCollaboration(store);
  const connection = await sync.openDocument(document.id, 1);
  const binding = bindDocument(connection.document!);
  try {
    binding.editor.tf.insertText('Client paragraph.');
    binding.editor.tf.unsetNodes('id', { at: [0] });
    if (!YjsEditor.isYjsEditor(binding.editor))
      throw new Error('Missing binding');
    YjsEditor.flushLocalChanges(binding.editor);
    expect(binding.editor.children[0]!.id).toBeUndefined();
    const current = await sync.read(document.id, 1);
    expect(typeof current.blocks[0]!.id).toBe('string');
    expect(binding.editor.children).toEqual(current.blocks);
    expect((await sync.read(document.id, 1)).blocks).toEqual(current.blocks);
    expect(store.readBody(document.id)).toEqual(current.blocks);
  } finally {
    binding.disconnect();
    await connection.disconnect();
    await sync.close();
    store.close();
  }
});

test('AI edits persist without a browser, reject stale targets, and deduplicate retries', async () => {
  const store = openStore(':memory:');
  const d = store.createDocument();
  const sync = createCollaboration(store);
  try {
    const request = {
      id: d.id,
      generation: 1,
      operationId: 'op-1',
      markdown: 'A useful paragraph.',
      mode: 'append' as const,
    };
    expect((await sync.edit(request)).status).toBe('applied');
    await sync.edit(request);
    const current = await sync.read(d.id, 1);
    expect(current.markdown.match(/A useful paragraph/g)?.length).toBe(1);
    const block = current.blocks.find((b) =>
      JSON.stringify(b).includes('useful'),
    )!;
    const result = await sync.edit({
      id: d.id,
      generation: 1,
      operationId: 'op-2',
      mode: 'replace',
      blockId: String(block.id),
      expectedFingerprint: 'stale',
      markdown: 'Overwrite',
    });
    expect(result.status).toBe('conflict');
    expect(
      (
        await sync.edit({
          id: d.id,
          generation: 1,
          operationId: 'op-3',
          mode: 'replace',
          blockId: String(block.id),
          expectedFingerprint: fingerprint(block),
          markdown: 'A clearer paragraph.',
        })
      ).status,
    ).toBe('applied');
    expect((await sync.read(d.id, 1)).markdown).toContain('clearer');
  } finally {
    await sync.close();
    store.close();
  }
});
test('restore switches generation and refuses stale offline clients', async () => {
  const store = openStore(':memory:');
  const d = store.createDocument();
  const sync = createCollaboration(store);
  try {
    const initial = store.listVersions(d.id)[0]!;
    await sync.edit({
      id: d.id,
      generation: 1,
      operationId: 'edit',
      mode: 'append',
      markdown: 'Later text',
    });
    const restored = await sync.restore(d.id, initial.id, 1);
    expect(restored.generation).toBe(2);
    await expect(sync.openDocument(d.id, 1)).rejects.toThrow();
    expect((await sync.read(d.id, 2)).markdown).not.toContain('Later text');
  } finally {
    await sync.close();
    store.close();
  }
});
