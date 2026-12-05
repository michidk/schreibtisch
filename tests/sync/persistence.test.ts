import { test, expect } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../../src/server/store';
import { createCollaboration } from '../../src/server/documents';
import { bindDocument } from '../../src/modules/documents/binding';
import { createDocumentEditor } from '../../src/modules/documents/schema';
import * as Y from 'yjs';

test('acknowledged body changes survive restart, including deletion-only edits', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'schreibtisch-'));
  const path = join(dir, 'test.sqlite');
  let store = openStore(path);
  const document = store.createDocument();
  let collab = createCollaboration(store);
  let direct = await collab.openDocument(document.id, 1);
  let binding = bindDocument(direct.document!);
  let editor = binding.editor;
  editor.tf.insertText('Keep me', { at: { path: [0, 0], offset: 0 } });
  binding.flush();
  const saved = collab.commit(direct.document!);
  expect(saved.commitRevision).toBeGreaterThan(0);
  binding.disconnect();
  await direct.disconnect();
  await collab.close();
  store.close();
  store = openStore(path);
  collab = createCollaboration(store);
  direct = await collab.openDocument(document.id, 1);
  binding = bindDocument(direct.document!);
  editor = binding.editor;
  expect(JSON.stringify(editor.children)).toContain('Keep me');
  editor.tf.delete({
    at: {
      anchor: { path: [0, 0], offset: 0 },
      focus: { path: [0, 0], offset: 4 },
    },
  });
  binding.flush();
  collab.commit(direct.document!);
  expect(JSON.stringify(store.readBody(document.id))).not.toContain('Keep me');
  binding.disconnect();
  await direct.disconnect();
  await collab.close();
  store.close();
  rmSync(dir, { recursive: true });
});
test('record edits reject stale revisions instead of overwriting instructions', () => {
  const store = openStore(':memory:');
  const d = store.createDocument();
  store.updateDocument(d.id, d.revision, {
    instructions: 'Author instructions',
  });
  expect(() =>
    store.updateDocument(d.id, d.revision, {
      instructions: 'Stale instructions',
    }),
  ).toThrow('changed');
  expect(store.getDocument(d.id).instructions).toBe('Author instructions');
  store.close();
});
