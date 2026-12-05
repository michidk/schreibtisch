import { saveProperties } from '../src/server/metadata-definitions';
import { test, expect } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRuntime } from '../src/server/api';
import { importImage } from '../src/server/image-import';
import { metadataSchema, type Metadata } from '../src/modules/metadata/schema';

test('metadata preserves legacy text, validates typed values, and prevents cross-document image references', async () => {
  const previous = process.env.UPSTREAM_TOKEN;
  process.env.UPSTREAM_TOKEN = 'metadata-test';
  const runtime = createRuntime(':memory:');
  const dir = mkdtempSync(join(tmpdir(), 'schreibtisch-metadata-'));
  const document = runtime.store.createDocument();
  const other = runtime.store.createDocument();
  const patch = (metadata: unknown) =>
    runtime.api(
      new Request(`https://writing.example/api/documents/${document.id}`, {
        method: 'PATCH',
        headers: {
          'x-schreibtisch-gate': 'metadata-test',
          origin: 'https://writing.example',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          revision: runtime.store.getDocument(document.id).revision,
          patch: { metadata },
        }),
      }),
    );
  try {
    runtime.store.sqlite.run('UPDATE documents SET metadata = ? WHERE id = ?', [
      JSON.stringify({ description: 'Existing Markdown **text**' }),
      document.id,
    ]);
    expect(runtime.store.getDocument(document.id).metadata.description).toEqual(
      { type: 'text', value: 'Existing Markdown **text**' },
    );
    const image = await importImage(runtime.store, dir, document.id, {
      source:
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0uUAAAAASUVORK5CYII=',
      name: 'Cover',
    });
    saveProperties(runtime.store, null, {
      revision: 1,
      fields: [
        { key: 'description', description: '', type: 'text' },
        { key: 'published', description: '', type: 'date' },
        { key: 'readingTime', description: '', type: 'number' },
        { key: 'cover', description: '', type: 'image' },
      ],
    });
    const fields = {
      description: { type: 'text', value: 'A **description**' },
      published: { type: 'date', value: '2026-12-02' },
      readingTime: { type: 'number', value: 3.5 },
      cover: { type: 'image', value: { url: image.url, alt: 'Cover artwork' } },
    } satisfies Metadata;
    expect((await patch(fields)).status).toBe(200);
    expect(runtime.store.getDocument(document.id).metadata).toEqual(fields);
    expect(
      (await patch({ date: { type: 'date', value: '2026-02-30' } })).status,
    ).toBe(400);
    expect(
      (await patch({ count: { type: 'number', value: '5' } })).status,
    ).toBe(400);
    expect(
      (
        await patch({
          cover: {
            type: 'image',
            value: { url: 'https://example.com/image.png', alt: '' },
          },
        })
      ).status,
    ).toBe(400);
    const alien = await importImage(runtime.store, dir, other.id, {
      source:
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0uUAAAAASUVORK5CYII=',
      name: 'Other cover',
    });
    expect(
      (
        await patch({
          cover: { type: 'image', value: { url: alien.url, alt: '' } },
        })
      ).status,
    ).toBe(400);
    expect(runtime.store.getDocument(document.id).metadata).toEqual(fields);
    expect(
      metadataSchema.parse({
        old: 'plain text',
        score: { type: 'number', value: 0 },
      }),
    ).toEqual({
      old: { type: 'text', value: 'plain text' },
      score: { type: 'number', value: 0 },
    });
  } finally {
    await runtime.close();
    rmSync(dir, { recursive: true, force: true });
    if (previous === undefined) delete process.env.UPSTREAM_TOKEN;
    else process.env.UPSTREAM_TOKEN = previous;
  }
});
