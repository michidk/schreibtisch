import { test, expect } from 'bun:test';
import { openStore } from '../../src/server/store';
import { createCollaboration } from '../../src/server/documents';
import { fingerprint } from '../../src/modules/documents/schema';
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
