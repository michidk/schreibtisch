import { test, expect } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { openStore } from '../src/server/store';
import { readDefaultDocumentTags } from '../src/server/tag-defaults';
import {
  documentTags,
  listTags,
  saveTag,
  deleteTag,
  saveDefaultDocumentTags,
} from '../src/server/tags';
import { projects, settings } from '../src/server/db/schema';
import { createRuntime } from '../src/server/api';

test('starter tags are shared with empty projects and draft applies only to new documents', () => {
  const dir = mkdtempSync(join(tmpdir(), 'schreibtisch-default-tags-'));
  const path = join(dir, 'db.sqlite');
  let store = openStore(path);
  try {
    const initial = listTags(store, null);
    expect(initial.map((tag) => tag.name)).toEqual([
      'draft',
      'in-review',
      'published',
    ]);
    const draft = initial.find((tag) => tag.name === 'draft')!;
    expect(readDefaultDocumentTags(store.db).tagIds).toEqual([draft.id]);
    const original = store.createDocument();
    expect(documentTags(store, original.id).assignments).toEqual([
      { kind: 'document', id: original.id, tagId: draft.id },
    ]);
    store.db
      .insert(projects)
      .values({ id: 'empty', name: 'Empty project' })
      .run();
    const inProject = store.createDocument('New', 'empty');
    expect(documentTags(store, inProject.id).tags).toHaveLength(3);
    expect(documentTags(store, inProject.id).assignments[0]?.tagId).toBe(
      draft.id,
    );
    const review = initial.find((tag) => tag.name === 'in-review')!;
    let defaults = saveDefaultDocumentTags(store, {
      tagIds: [draft.id, review.id],
      revision: 1,
    });
    expect(documentTags(store, original.id).assignments).toHaveLength(1);
    const both = store.createDocument();
    expect(
      documentTags(store, both.id).assignments.map((row) => row.tagId),
    ).toEqual([draft.id, review.id]);
    expect(() =>
      saveDefaultDocumentTags(store, { tagIds: [], revision: 1 }),
    ).toThrow('changed elsewhere');
    const local = saveTag(store, {
      name: 'Local',
      description: '',
      color: '#123456',
      projectId: 'empty',
    });
    expect(() =>
      saveDefaultDocumentTags(store, {
        tagIds: [local.id],
        revision: defaults.revision,
      }),
    ).toThrow('global tags');
    expect(() =>
      saveDefaultDocumentTags(store, {
        tagIds: [crypto.randomUUID()],
        revision: defaults.revision,
      }),
    ).toThrow('global tags');
    defaults = saveDefaultDocumentTags(store, {
      tagIds: [],
      revision: defaults.revision,
    });
    const plain = store.createDocument();
    expect(documentTags(store, plain.id).assignments).toHaveLength(0);
    deleteTag(store, draft.id, draft.revision);
    store.close();
    store = openStore(path);
    expect(listTags(store, null).some((tag) => tag.id === draft.id)).toBe(
      false,
    );
    expect(readDefaultDocumentTags(store.db)).toEqual(defaults);
    expect(
      documentTags(store, store.createDocument().id).assignments,
    ).toHaveLength(0);
    const before = store.createDocument();
    store.db
      .delete(settings)
      .where(eq(settings.key, 'default-document-tags'))
      .run();
    store.close();
    store = openStore(path);
    expect(documentTags(store, before.id).assignments).toHaveLength(0);
    expect(listTags(store, null)).toHaveLength(3);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('deleting a default tag removes it from defaults and new documents still create successfully', () => {
  const store = openStore(':memory:');
  try {
    const draft = listTags(store, null).find((tag) => tag.name === 'draft')!;
    deleteTag(store, draft.id, draft.revision);
    expect(readDefaultDocumentTags(store.db)).toEqual({
      tagIds: [],
      revision: 2,
    });
    expect(
      documentTags(store, store.createDocument().id).assignments,
    ).toHaveLength(0);
  } finally {
    store.close();
  }
});

test('default tags API is authenticated and revisioned', async () => {
  const previous = process.env.UPSTREAM_TOKEN;
  process.env.UPSTREAM_TOKEN = 'default-tags-test';
  const runtime = createRuntime(':memory:');
  const call = (method: string, body?: unknown, authenticated = true) =>
    runtime.api(
      new Request('https://writing.example/api/default-document-tags', {
        method,
        headers: {
          'content-type': 'application/json',
          ...(authenticated
            ? { 'x-schreibtisch-gate': 'default-tags-test' }
            : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
  try {
    expect((await call('GET', undefined, false)).status).toBe(401);
    expect((await call('GET')).status).toBe(200);
    expect((await call('PUT', { tagIds: ['bad'], revision: 1 })).status).toBe(
      400,
    );
    expect((await call('PUT', { tagIds: [], revision: 1 })).status).toBe(200);
    expect((await call('PUT', { tagIds: [], revision: 1 })).status).toBe(409);
  } finally {
    await runtime.close();
    if (previous === undefined) delete process.env.UPSTREAM_TOKEN;
    else process.env.UPSTREAM_TOKEN = previous;
  }
});
