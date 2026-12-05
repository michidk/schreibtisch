import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../src/server/store';
import { importImage } from '../src/server/image-import';
import { assets } from '../src/server/db/schema';

test('clipboard images become persistent local assets and private URLs are rejected', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'schreibtisch-images-'));
  const store = openStore(':memory:');
  try {
    const document = store.createDocument();
    const png =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0uUAAAAASUVORK5CYII=';
    const result = await importImage(store, dir, document.id, {
      source: `data:image/png;base64,${png}`,
      name: 'Clipboard',
    });
    expect(result.url).toBe(`/api/assets/${result.id}`);
    const row = store.db.select().from(assets).get()!;
    expect(row.mime).toBe('image/png');
    expect(row.documentId).toBe(document.id);
    expect(readFileSync(row.path)).toEqual(Buffer.from(png, 'base64'));
    await expect(
      importImage(store, dir, document.id, {
        source: 'http://127.0.0.1/image.png',
        name: '',
      }),
    ).rejects.toThrow('Private');
    await expect(
      importImage(store, dir, document.id, {
        source: 'data:image/png;base64,PHNjcmlwdD4=',
        name: '',
      }),
    ).rejects.toThrow('PNG');
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('image editing reads only assets owned by the document and saves immutable versions', async () => {
  const { prepareImage, readImage, saveImage } =
    await import('../src/server/image-import');
  const dir = mkdtempSync(join(tmpdir(), 'schreibtisch-image-edit-'));
  const store = openStore(':memory:');
  try {
    const document = store.createDocument();
    const other = store.createDocument();
    const bytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0uUAAAAASUVORK5CYII=',
      'base64',
    );
    const original = await saveImage(
      store,
      dir,
      document.id,
      bytes,
      'Original',
    );
    expect(await prepareImage(store, dir, document.id, original.url)).toEqual(
      original,
    );
    expect(
      (await readImage(store, dir, document.id, original.url)).bytes,
    ).toEqual(new Uint8Array(bytes));
    await expect(readImage(store, dir, other.id, original.url)).rejects.toThrow(
      'this document',
    );
    const revised = await saveImage(store, dir, document.id, bytes, 'Edited');
    expect(revised.id).not.toBe(original.id);
    expect(
      (await readImage(store, dir, document.id, original.url)).bytes,
    ).toEqual(new Uint8Array(bytes));
    expect(store.db.select().from(assets).all()).toHaveLength(2);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
