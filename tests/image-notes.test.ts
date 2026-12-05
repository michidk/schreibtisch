import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../src/server/store';
import { createCollaboration } from '../src/server/documents';
import { duplicateDocument } from '../src/server/duplicate-document';
import { bindDocument } from '../src/modules/documents/binding';
import {
  captureImageNote,
  resolveNoteImage,
  resolveNoteAnchor,
} from '../src/modules/documents/note-anchor';
import { createDocumentEditor } from '../src/modules/documents/schema';
import { noteSchema } from '../src/lib/api';

test('image notes persist, follow moves and edits, and detach without losing the note when deleted', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'schreibtisch-image-notes-'));
  const path = join(dir, 'test.sqlite');
  let store = openStore(path);
  let sync = createCollaboration(store);
  const document = store.createDocument();
  let direct = await sync.openDocument(document.id, 1);
  let binding = bindDocument(direct.document!);
  try {
    binding.editor.tf.insertNodes(
      [
        {
          type: 'img',
          url: 'https://example.com/image.png',
          alt: 'A diagram',
          children: [{ text: '' }],
        },
        {
          type: 'img',
          url: 'https://example.com/image.png',
          alt: 'Same source, different image',
          children: [{ text: '' }],
        },
      ],
      { at: [1] },
    );
    const anchor = captureImageNote(binding.editor, document.id, 1, [1]);
    const note = store.createNote(document.id, {
      id: anchor.id,
      title: '',
      body: '**Update** this diagram',
      anchor,
    });
    expect(noteSchema.parse(note).anchor).toEqual(anchor);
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
    expect(store.getDocument(document.id).notes[0]?.anchor).toEqual(anchor);
    expect(
      resolveNoteImage(binding.editor, anchor, document.id, 1)?.[1],
    ).toEqual([1]);
    binding.editor.tf.moveNodes({ at: [1], to: [0] });
    binding.editor.tf.setNodes(
      { url: 'https://example.com/cropped.png', alt: 'Edited diagram' },
      { at: [0] },
    );
    binding.flush();
    expect(
      resolveNoteImage(binding.editor, anchor, document.id, 1)?.[1],
    ).toEqual([0]);
    expect(
      resolveNoteAnchor(binding.editor, anchor, document.id, 1),
    ).not.toBeNull();
    expect(
      resolveNoteImage(binding.editor, anchor, 'other', 1),
    ).toBeUndefined();
    expect(
      resolveNoteImage(binding.editor, anchor, document.id, 2),
    ).toBeUndefined();
    sync.commit(direct.document!);
    const copy = await duplicateDocument(store, sync, dir, document.id);
    const copiedAnchor = copy.notes[0]?.anchor;
    expect(copiedAnchor?.documentId).toBe(copy.id);
    if (!copiedAnchor) throw new Error('Missing copied image anchor');
    const copiedContent = await sync.read(copy.id, copy.generation);
    expect(
      resolveNoteImage(
        createDocumentEditor(copiedContent.blocks),
        copiedAnchor,
        copy.id,
        copy.generation,
      )?.[0].url,
    ).toBe('https://example.com/cropped.png');
    binding.editor.tf.removeNodes({ at: [0] });
    binding.flush();
    expect(
      resolveNoteImage(binding.editor, anchor, document.id, 1),
    ).toBeUndefined();
    expect(store.getDocument(document.id).notes[0]?.body).toBe(
      '**Update** this diagram',
    );
    expect(() => captureImageNote(binding.editor, document.id, 1, [0])).toThrow(
      'image no longer exists',
    );
  } finally {
    binding.disconnect();
    await direct.disconnect();
    await sync.close();
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
