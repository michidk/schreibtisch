import { saveProperties } from '../src/server/metadata-definitions';
import { test, expect } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../src/server/store';
import {
  assignTag,
  deleteTag,
  documentTags,
  documentTagSummaries,
  listTags,
  saveTag,
  saveDefaultDocumentTags,
} from '../src/server/tags';
import { projects, tagAssignments } from '../src/server/db/schema';

test('scoped tags persist, validate ownership, update everywhere, and cascade without removing content', () => {
  const dir = mkdtempSync(join(tmpdir(), 'schreibtisch-tags-'));
  const store = openStore(join(dir, 'db.sqlite'));
  saveDefaultDocumentTags(store, { tagIds: [], revision: 1 });
  try {
    const document = store.createDocument();
    const other = store.createDocument();
    const global = saveTag(store, {
      name: 'Research',
      description: 'Sources',
      color: '#AABBCC',
      projectId: null,
    });
    const local = saveTag(store, {
      name: 'Research',
      description: '',
      color: '#112233',
      projectId: document.projectId,
    });
    expect(global.color).toBe('#aabbcc');
    expect(listTags(store, null)).toHaveLength(4);
    expect(() => saveTag(store, { ...global, name: 'research' })).toThrow(
      'already exists',
    );
    expect(() => saveTag(store, { ...global, color: 'red' })).toThrow();
    expect(documentTags(store, document.id).tags).toHaveLength(5);
    const note = store.createNote(document.id, {
      id: crypto.randomUUID(),
      title: '',
      body: '**Thought**',
    });
    const target = { kind: 'note', id: note.id } as const;
    assignTag(store, document.id, { target, tagId: global.id, applied: true });
    assignTag(store, document.id, { target, tagId: global.id, applied: true });
    expect(documentTags(store, document.id).assignments).toHaveLength(1);
    expect(() =>
      assignTag(store, other.id, { target, tagId: global.id, applied: true }),
    ).toThrow('not found');
    const updated = saveTag(
      store,
      { ...global, name: 'Reading', color: '#445566' },
      global,
    );
    expect(
      documentTags(store, document.id).tags.find((tag) => tag.id === global.id)
        ?.name,
    ).toBe('Reading');
    expect(() => deleteTag(store, global.id, 1)).toThrow('changed');
    const archived = store.archiveNote(document.id, note.id, 1, true);
    expect(archived.archived).toBe(true);
    expect(documentTags(store, document.id).assignments).toHaveLength(1);
    expect(() => store.archiveNote(document.id, note.id, 1, false)).toThrow(
      'changed',
    );
    expect(
      store.archiveNote(document.id, note.id, archived.revision, false)
        .archived,
    ).toBe(false);
    deleteTag(store, global.id, updated.revision);
    expect(documentTags(store, document.id).assignments).toHaveLength(0);
    expect(store.getDocument(document.id).notes[0]?.body).toBe('**Thought**');
    assignTag(store, document.id, { target, tagId: local.id, applied: true });
    store.deleteNote(document.id, note.id, 3);
    expect(store.db.select().from(tagAssignments).all()).toHaveLength(0);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('project moves and metadata deletion remove obsolete tag assignments', () => {
  const dir = mkdtempSync(join(tmpdir(), 'schreibtisch-tags-'));
  const store = openStore(join(dir, 'db.sqlite'));
  saveDefaultDocumentTags(store, { tagIds: [], revision: 1 });
  try {
    const document = store.createDocument();
    store.db
      .insert(projects)
      .values({
        id: 'other',
        name: 'Other',
      })
      .run();
    const local = saveTag(store, {
      name: 'Local',
      description: '',
      color: '#123456',
      projectId: document.projectId,
    });
    const global = saveTag(store, {
      name: 'Global',
      description: '',
      color: '#123456',
      projectId: null,
    });
    saveProperties(store, null, {
      revision: 1,
      fields: [{ key: 'summary', description: '', type: 'text' }],
    });
    let saved = store.updateDocument(document.id, document.revision, {
      metadata: { summary: { type: 'text', value: 'hello' } },
    });
    assignTag(store, document.id, {
      target: { kind: 'document', id: document.id },
      tagId: local.id,
      applied: true,
    });
    assignTag(store, document.id, {
      target: { kind: 'metadata', id: 'summary' },
      tagId: global.id,
      applied: true,
    });
    saved = store.updateDocument(document.id, saved.revision, {
      metadata: {},
      projectId: 'other',
    });
    expect(
      documentTags(store, document.id).tags.map((tag) => tag.id),
    ).toContain(global.id);
    expect(
      documentTags(store, document.id).tags.map((tag) => tag.id),
    ).not.toContain(local.id);
    expect(store.db.select().from(tagAssignments).all()).toHaveLength(0);
    expect(() =>
      assignTag(store, document.id, {
        target: { kind: 'document', id: document.id },
        tagId: local.id,
        applied: true,
      }),
    ).toThrow('not available');
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('tag API validates payloads, authenticates, and persists across restart', async () => {
  const { createRuntime } = await import('../src/server/api');
  const dir = mkdtempSync(join(tmpdir(), 'schreibtisch-tag-api-'));
  const path = join(dir, 'db.sqlite');
  const previous = process.env.UPSTREAM_TOKEN;
  process.env.UPSTREAM_TOKEN = 'tag-api-test';
  let runtime = createRuntime(path);
  const call = (
    path: string,
    method = 'GET',
    body?: unknown,
    authenticated = true,
  ) =>
    runtime.api(
      new Request(`https://writing.example${path}`, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(authenticated ? { 'x-schreibtisch-gate': 'tag-api-test' } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
  try {
    expect((await call('/api/tags', 'GET', undefined, false)).status).toBe(401);
    expect(
      (
        await call('/api/tags', 'POST', {
          name: '',
          color: 'bad',
          projectId: null,
        })
      ).status,
    ).toBe(400);
    const response = await call('/api/tags', 'POST', {
      name: 'Useful',
      color: '#123456',
      projectId: null,
    });
    expect(response.status).toBe(201);
    const { tagSchema, documentTagsSchema } =
      await import('../src/modules/tags/schema');
    const tag = tagSchema.parse(await response.json());
    saveDefaultDocumentTags(runtime.store, { tagIds: [], revision: 1 });
    const document = runtime.store.createDocument();
    const url = `/api/documents/${document.id}/tags`;
    expect(
      (
        await call(url, 'PUT', {
          target: { kind: 'document', id: document.id },
          tagId: tag.id,
          applied: true,
        })
      ).status,
    ).toBe(200);
    await runtime.close();
    runtime = createRuntime(path);
    const saved = documentTagsSchema.parse(await (await call(url)).json());
    expect(saved.assignments).toEqual([
      { kind: 'document', id: document.id, tagId: tag.id },
    ]);
    expect(
      (await call(`/api/tags/${tag.id}`, 'PUT', { ...tag, name: 'Changed' }))
        .status,
    ).toBe(200);
    expect(
      (await call(`/api/tags/${tag.id}`, 'DELETE', { revision: tag.revision }))
        .status,
    ).toBe(409);
    expect(
      (
        await call(`/api/tags/${tag.id}`, 'DELETE', {
          revision: tag.revision + 1,
        })
      ).status,
    ).toBe(200);
  } finally {
    await runtime.close();
    if (previous === undefined) delete process.env.UPSTREAM_TOKEN;
    else process.env.UPSTREAM_TOKEN = previous;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('document accents use only assigned document tags in stable order and reflect color changes', () => {
  const store = openStore(':memory:');
  try {
    saveDefaultDocumentTags(store, { tagIds: [], revision: 1 });
    const document = store.createDocument();
    const untagged = store.createDocument();
    const first = saveTag(store, {
      name: 'Alpha',
      description: '',
      color: '#112233',
      projectId: null,
    });
    const second = saveTag(store, {
      name: 'Beta',
      description: '',
      color: '#445566',
      projectId: document.projectId,
    });
    const noteOnly = saveTag(store, {
      name: 'Note only',
      description: '',
      color: '#778899',
      projectId: null,
    });
    const note = store.createNote(document.id, {
      id: crypto.randomUUID(),
      title: '',
      body: 'Note',
    });
    assignTag(store, document.id, {
      target: { kind: 'note', id: note.id },
      tagId: noteOnly.id,
      applied: true,
    });
    for (const tag of [second, first])
      assignTag(store, document.id, {
        target: { kind: 'document', id: document.id },
        tagId: tag.id,
        applied: true,
      });
    expect(
      documentTagSummaries(store)[document.id]?.map((tag) => tag.name),
    ).toEqual(['Alpha', 'Beta']);
    expect(documentTagSummaries(store)[untagged.id]).toBeUndefined();
    saveTag(store, { ...first, color: '#abcdef' }, first);
    expect(documentTagSummaries(store)[document.id]?.[0]?.color).toBe(
      '#abcdef',
    );
    assignTag(store, document.id, {
      target: { kind: 'document', id: document.id },
      tagId: second.id,
      applied: false,
    });
    expect(documentTagSummaries(store)[document.id]).toHaveLength(1);
    deleteTag(store, first.id, first.revision + 1);
    expect(documentTagSummaries(store)[document.id]).toBeUndefined();
  } finally {
    store.close();
  }
});

test('tag usage restricts assignments and removing document usage clears defaults atomically', () => {
  const store = openStore(':memory:');
  try {
    const document = store.createDocument();
    const note = store.createNote(document.id, {
      id: crypto.randomUUID(),
      title: '',
      body: 'Keep this note',
    });
    const tag = saveTag(store, {
      name: 'Restricted',
      color: '#123456',
      projectId: null,
      allowedKinds: ['document', 'note'],
    });
    saveDefaultDocumentTags(store, { tagIds: [tag.id], revision: 1 });
    assignTag(store, document.id, {
      target: { kind: 'document', id: document.id },
      tagId: tag.id,
      applied: true,
    });
    assignTag(store, document.id, {
      target: { kind: 'note', id: note.id },
      tagId: tag.id,
      applied: true,
    });
    const restricted = saveTag(store, { ...tag, allowedKinds: ['note'] }, tag);
    expect(
      listTags(store, null).find((item) => item.id === tag.id)?.allowedKinds,
    ).toEqual(['note']);
    const remaining = documentTags(store, document.id).assignments.filter(
      (item) => item.tagId === tag.id,
    );
    expect(remaining).toEqual([{ kind: 'note', id: note.id, tagId: tag.id }]);
    expect(
      documentTagSummaries(store)[document.id]?.some(
        (item) => item.id === tag.id,
      ) ?? false,
    ).toBe(false);
    expect(() =>
      assignTag(store, document.id, {
        target: { kind: 'document', id: document.id },
        tagId: tag.id,
        applied: true,
      }),
    ).toThrow('not enabled');
    expect(() =>
      saveDefaultDocumentTags(store, { tagIds: [tag.id], revision: 3 }),
    ).toThrow('enabled for documents');
    const next = store.createDocument();
    expect(documentTags(store, next.id).assignments).toEqual([]);
    expect(store.getDocument(document.id).notes[0]?.body).toBe(
      'Keep this note',
    );
    expect(() =>
      saveTag(store, { ...restricted, allowedKinds: [] }, restricted),
    ).toThrow('Choose at least one');
  } finally {
    store.close();
  }
});
