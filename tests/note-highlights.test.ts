import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../src/server/store';
import {
  assignTag,
  deleteTag,
  documentTags,
  saveTag,
} from '../src/server/tags';
import { documentTagsSchema } from '../src/modules/tags/schema';
import {
  noteHighlightBackground,
  noteHighlightColors,
} from '../src/modules/documents/note-highlights';

test('note highlights follow scoped label assignment, recoloring, removal and deletion', () => {
  const dir = mkdtempSync(join(tmpdir(), 'schreibtisch-note-colors-'));
  const store = openStore(join(dir, 'db.sqlite'));
  try {
    const document = store.createDocument();
    const note = store.createNote(document.id, {
      id: crypto.randomUUID(),
      title: '',
      body: 'Keep this wording',
    });
    const global = saveTag(store, {
      name: 'A review',
      description: '',
      color: '#ff0000',
      projectId: null,
    });
    const project = saveTag(store, {
      name: 'B source',
      description: '',
      color: '#0000ff',
      projectId: document.projectId,
    });
    const colors = () =>
      noteHighlightColors(
        documentTagsSchema.parse(documentTags(store, document.id)),
      ).get(note.id) ?? [];
    const target = { kind: 'note', id: note.id } as const;
    expect(colors()).toEqual([]);
    assignTag(store, document.id, {
      target: { kind: 'document', id: document.id },
      tagId: global.id,
      applied: true,
    });
    expect(colors()).toEqual([]);
    assignTag(store, document.id, { target, tagId: project.id, applied: true });
    assignTag(store, document.id, { target, tagId: global.id, applied: true });
    expect(colors()).toEqual(['#ff0000', '#0000ff']);
    expect(noteHighlightBackground(colors())).toContain('#ff000033');
    expect(noteHighlightBackground(colors())).toContain('#0000ff33');
    const updated = saveTag(store, { ...global, color: '#00ff00' }, global);
    expect(colors()).toEqual(['#00ff00', '#0000ff']);
    assignTag(store, document.id, {
      target,
      tagId: project.id,
      applied: false,
    });
    expect(colors()).toEqual(['#00ff00']);
    deleteTag(store, updated.id, updated.revision);
    expect(noteHighlightBackground(colors())).toBeUndefined();
    expect(store.getDocument(document.id).notes[0]?.body).toBe(
      'Keep this wording',
    );
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
