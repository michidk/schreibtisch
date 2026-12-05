import { test, expect } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../src/server/store';
import {
  readProperties,
  resolvedProperties,
  saveProperties,
} from '../src/server/metadata-definitions';
import { projects } from '../src/server/db/schema';
import { createRuntime } from '../src/server/api';
import {
  propertySettingsSchema,
  resolvedPropertiesSchema,
} from '../src/modules/metadata/definitions';

test('properties combine app and project definitions, guard types and revisions, and preserve values across removal and restart', () => {
  const dir = mkdtempSync(join(tmpdir(), 'schreibtisch-properties-'));
  const path = join(dir, 'db.sqlite');
  let store = openStore(path);
  try {
    const document = store.createDocument();
    store.db.insert(projects).values({ id: 'other', name: 'Other' }).run();
    const global = saveProperties(store, null, {
      revision: 1,
      fields: [
        { key: 'description', description: 'Short summary', type: 'text' },
      ],
    });
    saveProperties(store, document.projectId, {
      revision: 1,
      fields: [{ key: 'published', description: '', type: 'date' }],
    });
    expect(
      resolvedProperties(store.db, document.projectId).map(
        (field) => field.key,
      ),
    ).toEqual(['description', 'published']);
    expect(
      resolvedProperties(store.db, 'other').map((field) => field.key),
    ).toEqual(['description']);
    expect(() =>
      saveProperties(store, null, { ...global, revision: 1 }),
    ).toThrow('changed elsewhere');
    expect(() =>
      saveProperties(store, 'other', {
        revision: 1,
        fields: [{ key: 'Description', description: '', type: 'text' }],
      }),
    ).toThrow('already defined');
    expect(() =>
      saveProperties(store, 'missing', { revision: 1, fields: [] }),
    ).toThrow('Project not found');
    expect(() =>
      saveProperties(store, null, {
        ...global,
        fields: [{ key: 'description', description: '', type: 'number' }],
      }),
    ).toThrow('cannot change');
    expect(() =>
      store.updateDocument(document.id, document.revision, {
        metadata: { unknown: { type: 'text', value: 'No' } },
      }),
    ).toThrow('settings first');
    const saved = store.updateDocument(document.id, document.revision, {
      metadata: {
        description: { type: 'text', value: 'Keep my words' },
        published: { type: 'date', value: '2026-12-03' },
      },
    });
    expect(() =>
      store.updateDocument(document.id, saved.revision, {
        metadata: { published: { type: 'number', value: 42 } },
      }),
    ).toThrow('must be date');
    expect(store.getDocument(document.id).metadata.description?.value).toBe(
      'Keep my words',
    );
    saveProperties(store, null, { revision: global.revision, fields: [] });
    expect(store.getDocument(document.id).metadata.description?.value).toBe(
      'Keep my words',
    );
    expect(() =>
      saveProperties(store, null, {
        revision: global.revision + 1,
        fields: [{ key: 'description', description: '', type: 'number' }],
      }),
    ).toThrow('different type');
    store.close();
    store = openStore(path);
    expect(readProperties(store.db, document.projectId).fields[0]?.key).toBe(
      'published',
    );
    expect(store.getDocument(document.id).metadata.description?.value).toBe(
      'Keep my words',
    );
    expect(
      propertySettingsSchema.safeParse({
        revision: 1,
        fields: [
          { key: 'A', type: 'text' },
          { key: 'a', type: 'text' },
        ],
      }).success,
    ).toBe(false);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('property API authenticates, validates, and returns inherited fields for documents', async () => {
  const previous = process.env.UPSTREAM_TOKEN;
  process.env.UPSTREAM_TOKEN = 'property-test';
  const runtime = createRuntime(':memory:');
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
          ...(authenticated ? { 'x-schreibtisch-gate': 'property-test' } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
  try {
    expect(
      (await call('/api/metadata-properties', 'GET', undefined, false)).status,
    ).toBe(401);
    expect(
      (
        await call('/api/metadata-properties', 'PUT', {
          revision: 1,
          fields: [{ key: 'x', type: 'invalid' }],
        })
      ).status,
    ).toBe(400);
    const response = await call('/api/metadata-properties', 'PUT', {
      revision: 1,
      fields: [
        { key: 'cover', type: 'image' },
        { key: 'score', type: 'number' },
      ],
    });
    expect(response.status).toBe(200);
    expect(
      propertySettingsSchema.parse(await response.json()).fields,
    ).toHaveLength(2);
    expect(
      (
        await call('/api/metadata-properties', 'PUT', {
          revision: 1,
          fields: [],
        })
      ).status,
    ).toBe(409);
    const document = runtime.store.createDocument();
    const definitions = resolvedPropertiesSchema.parse(
      await (
        await call(`/api/documents/${document.id}/metadata-properties`)
      ).json(),
    );
    expect(definitions.map((field) => field.type)).toEqual(['image', 'number']);
    expect(
      (await call('/api/metadata-properties?projectId=missing')).status,
    ).toBe(404);
  } finally {
    await runtime.close();
    if (previous === undefined) delete process.env.UPSTREAM_TOKEN;
    else process.env.UPSTREAM_TOKEN = previous;
  }
});
