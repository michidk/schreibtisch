import { test, expect } from 'bun:test';
import { Database } from 'bun:sqlite';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { migrate } from 'drizzle-orm/bun-sqlite/migrator';
import {
  mkdtempSync,
  mkdirSync,
  copyFileSync,
  readFileSync,
  writeFileSync,
  rmSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openStore } from '../src/server/store';

test('notes have independent revisions, dates, persistence and document ownership', () => {
  const dir = mkdtempSync(join(tmpdir(), 'schreibtisch-notes-'));
  const path = join(dir, 'notes.sqlite');
  let store = openStore(path);
  try {
    const document = store.createDocument();
    const input = { id: crypto.randomUUID(), title: '', body: 'First thought' };
    const first = store.createNote(document.id, input);
    expect(first.title).toBe(
      new Date(first.createdAt).toISOString().slice(0, 10),
    );
    expect(first.updatedAt).toBe(first.createdAt);
    expect(store.createNote(document.id, input).id).toBe(first.id);
    const second = store.createNote(document.id, {
      id: crypto.randomUUID(),
      title: 'Research',
      body: 'Second thought',
    });
    store.updateDocument(document.id, document.revision, {
      title: 'Changed independently',
    });
    const edited = store.updateNote(document.id, first.id, 1, {
      title: 'Idea',
      body: 'Expanded thought',
    });
    expect(edited.createdAt).toBe(first.createdAt);
    expect(edited.updatedAt).toBeGreaterThanOrEqual(first.updatedAt);
    expect(edited.revision).toBe(2);
    expect(() =>
      store.updateNote(document.id, first.id, 1, { title: '', body: 'Stale' }),
    ).toThrow('changed');
    const other = store.createDocument();
    expect(() =>
      store.updateNote(other.id, first.id, 2, {
        title: '',
        body: 'Wrong document',
      }),
    ).toThrow('not found');
    store.close();
    store = openStore(path);
    expect(store.getDocument(document.id).notes).toHaveLength(2);
    expect(
      store.getDocument(document.id).notes.find((n) => n.id === first.id)?.body,
    ).toBe('Expanded thought');
    store.deleteNote(document.id, second.id, 1);
    expect(store.getDocument(document.id).notes).toHaveLength(1);
    store.archive(document.id);
    store.deleteDocument(document.id);
    expect(
      store.sqlite.query('select count(*) as count from document_notes').get(),
    ).toEqual({ count: 0 });
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('migration preserves the previous document notes and timestamps', () => {
  const dir = mkdtempSync(join(tmpdir(), 'schreibtisch-notes-migration-'));
  const migrations = join(dir, 'drizzle');
  mkdirSync(join(migrations, 'meta'), { recursive: true });
  const journal = JSON.parse(
    readFileSync('drizzle/meta/_journal.json', 'utf8'),
  );
  journal.entries = journal.entries.filter(
    (entry: { idx: number }) => entry.idx < 3,
  );
  writeFileSync(
    join(migrations, 'meta/_journal.json'),
    JSON.stringify(journal),
  );
  for (const entry of journal.entries)
    copyFileSync(
      `drizzle/${entry.tag}.sql`,
      join(migrations, `${entry.tag}.sql`),
    );
  const path = join(dir, 'old.sqlite');
  const sqlite = new Database(path);
  try {
    migrate(drizzle(sqlite), { migrationsFolder: migrations });
    sqlite.exec(
      "INSERT INTO projects (id, name) VALUES ('default', 'General')",
    );
    sqlite
      .query(
        'INSERT INTO documents (id, projectId, state, notes, createdAt, updatedAt, savedAt) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        'legacy',
        'default',
        Buffer.alloc(0),
        'Keep these ideas',
        1700000000000,
        1700000010000,
        1700000010000,
      );
  } finally {
    sqlite.close();
  }
  const store = openStore(path);
  try {
    const notes = store.getDocument('legacy').notes;
    expect(notes).toHaveLength(1);
    expect(notes[0]?.body).toBe('Keep these ideas');
    expect(notes[0]?.anchor).toBeNull();
    expect(notes[0]?.createdAt).toBe(1700000000000);
    expect(notes[0]?.updatedAt).toBe(1700000010000);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('note API creates, edits and deletes individual notes', async () => {
  const { createRuntime } = await import('../src/server/api');
  const previous = process.env.UPSTREAM_TOKEN;
  process.env.UPSTREAM_TOKEN = 'note-api-test';
  const runtime = createRuntime(':memory:');
  const document = runtime.store.createDocument();
  const id = crypto.randomUUID();
  const call = (path: string, method: string, body: unknown) =>
    runtime.api(
      new Request(
        `https://writing.example/api/documents/${document.id}/notes${path}`,
        {
          method,
          headers: {
            'x-schreibtisch-gate': 'note-api-test',
            'content-type': 'application/json',
            origin: 'https://writing.example',
          },
          body: JSON.stringify(body),
        },
      ),
    );
  try {
    expect((await call('', 'POST', { id, body: 'New idea' })).status).toBe(201);
    expect(
      (
        await call(`/${id}`, 'PATCH', {
          revision: 1,
          title: 'A title',
          body: 'Edited idea',
        })
      ).status,
    ).toBe(200);
    expect(
      (await call(`/${id}`, 'PATCH', { revision: 1, body: 'Stale' })).status,
    ).toBe(409);
    const anchor = {
      id: crypto.randomUUID(),
      documentId: document.id,
      generation: document.generation,
      text: 'Selected words',
      anchor: [0],
      focus: [0],
    };
    expect(
      (await call(`/${id}/attachment`, 'PUT', { revision: 2, anchor })).status,
    ).toBe(200);
    expect(runtime.store.getDocument(document.id).notes[0]).toMatchObject({
      title: 'A title',
      body: 'Edited idea',
      anchor,
      revision: 3,
    });
    expect(
      (await call(`/${id}/attachment`, 'PUT', { revision: 2, anchor: null }))
        .status,
    ).toBe(409);
    expect(
      (
        await call(`/${id}/attachment`, 'PUT', {
          revision: 3,
          anchor: { ...anchor, documentId: 'other' },
        })
      ).status,
    ).toBe(409);
    expect(
      (await call(`/${id}/attachment`, 'PUT', { revision: 3, anchor: null }))
        .status,
    ).toBe(200);
    expect(runtime.store.getDocument(document.id).notes[0]?.anchor).toBeNull();
    expect((await call(`/${id}`, 'DELETE', { revision: 4 })).status).toBe(200);
    expect(runtime.store.getDocument(document.id).notes).toEqual([]);
  } finally {
    await runtime.close();
    if (previous === undefined) delete process.env.UPSTREAM_TOKEN;
    else process.env.UPSTREAM_TOKEN = previous;
  }
});

test('new notes save selected labels atomically and retries do not duplicate them', async () => {
  const { createRuntime } = await import('../src/server/api');
  const { saveTag, documentTags } = await import('../src/server/tags');
  const previous = process.env.UPSTREAM_TOKEN;
  process.env.UPSTREAM_TOKEN = 'note-label-test';
  const runtime = createRuntime(':memory:');
  try {
    const document = runtime.store.createDocument();
    const tag = saveTag(runtime.store, {
      name: 'Review note',
      description: '',
      color: '#123456',
      projectId: null,
    });
    const id = crypto.randomUUID();
    const save = (noteId: string, tagIds: string[]) =>
      runtime.api(
        new Request(
          `https://writing.example/api/documents/${document.id}/notes`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-schreibtisch-gate': 'note-label-test',
            },
            body: JSON.stringify({ id: noteId, body: 'Remember this', tagIds }),
          },
        ),
      );
    expect((await save(id, [tag.id])).status).toBe(201);
    expect((await save(id, [tag.id])).status).toBe(201);
    expect(
      documentTags(runtime.store, document.id).assignments.filter(
        (item) => item.kind === 'note' && item.id === id,
      ),
    ).toEqual([{ kind: 'note', id, tagId: tag.id }]);
    const failed = crypto.randomUUID();
    expect((await save(failed, [tag.id, crypto.randomUUID()])).ok).toBe(false);
    expect(
      runtime.store
        .getDocument(document.id)
        .notes.some((note) => note.id === failed),
    ).toBe(false);
    expect(
      documentTags(runtime.store, document.id).assignments.some(
        (item) => item.id === failed,
      ),
    ).toBe(false);
  } finally {
    await runtime.close();
    if (previous === undefined) delete process.env.UPSTREAM_TOKEN;
    else process.env.UPSTREAM_TOKEN = previous;
  }
});
