import { test, expect } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../src/server/store';
import { createCollaboration } from '../src/server/documents';
import { bindDocument } from '../src/modules/documents/binding';
import { captureChatPassage } from '../src/modules/documents/chat-passage';
import { resolveNoteAnchor } from '../src/modules/documents/note-anchor';

test('attached notes persist and follow edits, detach on deletion, and stay out of exports', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'schreibtisch-note-anchors-'));
  const path = join(dir, 'test.sqlite');
  let store = openStore(path);
  const document = store.createDocument();
  let sync = createCollaboration(store);
  let direct = await sync.openDocument(document.id, 1);
  let binding = bindDocument(direct.document!);
  const noteId = crypto.randomUUID();
  try {
    binding.editor.tf.insertText('Before. Selected words. After.', {
      at: { path: [0, 0], offset: 0 },
    });
    const anchor = captureChatPassage(binding.editor, document.id, 1, {
      anchor: { path: [0, 0], offset: 8 },
      focus: { path: [0, 0], offset: 23 },
    });
    store.createNote(document.id, {
      id: noteId,
      title: '',
      body: '**Remember** this argument',
      anchor,
    });
    binding.flush();
    sync.commit(direct.document!);
    binding.disconnect();
    await direct.disconnect();
    await sync.close();
    store.close();
    store = openStore(path);
    sync = createCollaboration(store);
    direct = await sync.openDocument(document.id, 1);
    binding = bindDocument(direct.document!);
    const saved = store.getDocument(document.id).notes[0];
    expect(saved?.anchor).toEqual(anchor);
    binding.editor.tf.insertText('New intro. ', {
      at: { path: [0, 0], offset: 0 },
    });
    binding.flush();
    let range = resolveNoteAnchor(binding.editor, anchor, document.id, 1);
    expect(range).not.toBeNull();
    expect(binding.editor.api.string(range!)).toBe('Selected words.');
    binding.editor.tf.insertText('important ', {
      at: { path: [0, 0], offset: 28 },
    });
    binding.flush();
    range = resolveNoteAnchor(binding.editor, anchor, document.id, 1);
    expect(binding.editor.api.string(range!)).toContain('important');
    expect(
      resolveNoteAnchor(binding.editor, anchor, document.id, 2),
    ).toBeNull();
    expect(
      resolveNoteAnchor(binding.editor, anchor, 'another-document', 1),
    ).toBeNull();
    binding.editor.tf.delete({ at: range! });
    binding.flush();
    expect(
      resolveNoteAnchor(binding.editor, anchor, document.id, 1),
    ).toBeNull();
    expect(store.getDocument(document.id).notes[0]?.body).toContain('Remember');
    expect(store.getDocument(document.id).notes[0]?.anchor?.text).toBe(
      'Selected words.',
    );
    sync.commit(direct.document!);
    expect((await sync.read(document.id, 1)).markdown).not.toContain(
      'Remember',
    );
    expect(() =>
      store.createNote(document.id, {
        id: crypto.randomUUID(),
        title: '',
        body: '',
        anchor: { ...anchor, documentId: 'other' },
      }),
    ).toThrow('different document version');
    expect(() =>
      store.updateNote(document.id, noteId, 1, {
        title: '',
        body: '',
        anchor: { ...anchor, generation: 2 },
      }),
    ).toThrow('different document version');
    const detached = store.updateNote(document.id, noteId, 1, {
      title: 'Keep',
      body: 'Keep the note',
      anchor: null,
    });
    expect(detached.anchor).toBeNull();
  } finally {
    binding.disconnect();
    await direct.disconnect();
    await sync.close();
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
