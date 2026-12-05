import { test, expect } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../src/server/store';
import { createCollaboration } from '../src/server/documents';
import { bindDocument } from '../src/modules/documents/binding';
import {
  captureChatPassage,
  decodeChatMessage,
  encodeChatMessage,
} from '../src/modules/documents/chat-passage';

// Real persisted Yjs positions, shared by browser selection capture and server tools.
test('chat references survive restart, follow surrounding edits, and replace only the attached passage', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'schreibtisch-passage-'));
  const path = join(dir, 'test.sqlite');
  let store = openStore(path);
  const document = store.createDocument();
  let sync = createCollaboration(store);
  let direct = await sync.openDocument(document.id, 1);
  let binding = bindDocument(direct.document!);
  binding.editor.tf.insertText('Before. Selected words. After.', {
    at: { path: [0, 0], offset: 0 },
  });
  binding.flush();
  const passage = captureChatPassage(binding.editor, document.id, 1, {
    anchor: { path: [0, 0], offset: 8 },
    focus: { path: [0, 0], offset: 23 },
  });
  expect(passage.text).toBe('Selected words.');
  const encoded = encodeChatMessage('Make this clearer', [passage]);
  expect(decodeChatMessage(encoded).passages[0]).toEqual(passage);
  binding.editor.tf.insertText('New intro. ', {
    at: { path: [0, 0], offset: 0 },
  });
  binding.flush();
  sync.commit(direct.document!);
  binding.disconnect();
  await direct.disconnect();
  await sync.close();
  store.close();
  store = openStore(path);
  sync = createCollaboration(store);
  try {
    const context = await sync.readPassage(passage);
    expect(context.surroundingMarkdown).toContain('New intro. Before.');
    expect(context.surroundingMarkdown).toContain('After.');
    expect(context.text).toBe('Selected words.');
    expect(
      (await sync.editPassage(passage, 'Clearer words.', 'selection-edit'))
        .status,
    ).toBe('applied');
    expect((await sync.read(document.id, 1)).markdown).toContain(
      'New intro. Before. Clearer words. After.',
    );
    expect(
      await sync.editPassage(passage, 'Duplicate', 'selection-edit'),
    ).toMatchObject({ duplicate: true });
    await expect(
      sync.editPassage(passage, 'Overwrite', 'stale-edit'),
    ).rejects.toThrow('changed');
  } finally {
    await sync.close();
    store.close();
    rmSync(dir, { recursive: true });
  }
});

test('selection anchors exclude typing at both selection boundaries and preserve formatted surrounding text', async () => {
  const store = openStore(':memory:');
  const document = store.createDocument();
  const sync = createCollaboration(store);
  const direct = await sync.openDocument(document.id, 1);
  const binding = bindDocument(direct.document!);
  try {
    const editor = binding.editor;
    editor.tf.insertText('Before. Selected. After.', {
      at: { path: [0, 0], offset: 0 },
    });
    binding.flush();
    const passage = captureChatPassage(editor, document.id, 1, {
      anchor: { path: [0, 0], offset: 17 },
      focus: { path: [0, 0], offset: 8 },
    });
    editor.tf.insertText(' Tail', { at: { path: [0, 0], offset: 17 } });
    editor.tf.insertText('Head ', { at: { path: [0, 0], offset: 8 } });
    binding.flush();
    expect((await sync.readPassage(passage)).text).toBe('Selected.');
    await sync.editPassage(passage, 'Changed.', 'boundary-edit');
    expect((await sync.read(document.id, 1)).markdown).toContain(
      'Before. Head Changed. Tail After.',
    );
  } finally {
    binding.disconnect();
    await direct.disconnect();
    await sync.close();
    store.close();
  }
});

test('plain chat history remains readable without an attachment envelope', () => {
  expect(decodeChatMessage('A normal message')).toEqual({
    message: 'A normal message',
    passages: [],
  });
  expect(encodeChatMessage('A normal message', [])).toBe('A normal message');
});
