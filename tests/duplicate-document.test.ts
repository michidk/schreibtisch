import { saveProperties } from '../src/server/metadata-definitions';
import { assignTag, documentTags, saveTag } from '../src/server/tags';
import { expect, test } from 'bun:test';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { eq } from 'drizzle-orm';
import { createRuntime } from '../src/server/api';
import { duplicateDocument } from '../src/server/duplicate-document';
import { saveImage } from '../src/server/image-import';
import {
  saveWritingStyle,
  readWritingStyle,
} from '../src/server/writing-style';
import { assets } from '../src/server/db/schema';

test('duplicate copies live writing, notes, metadata, style, and independently owned images', async () => {
  const runtime = createRuntime(':memory:');
  const directory = await mkdtemp(join(tmpdir(), 'schreibtisch-duplicate-'));
  try {
    const original = runtime.store.createDocument('My article');
    const image = await saveImage(
      runtime.store,
      directory,
      original.id,
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlWQAAAAASUVORK5CYII=',
        'base64',
      ),
      'Picture',
    );
    saveProperties(runtime.store, null, {
      revision: 1,
      fields: [{ key: 'cover', description: '', type: 'image' }],
    });
    runtime.store.updateDocument(original.id, original.revision, {
      instructions: 'Keep my intent',
      metadata: {
        cover: { type: 'image', value: { url: image.url, alt: 'Cover' } },
      },
    });
    runtime.store.createNote(original.id, {
      id: crypto.randomUUID(),
      title: 'Note',
      body: `![Picture](${image.url})`,
    });
    saveWritingStyle(runtime.store, { scope: 'document', id: original.id }, 1, {
      specification: 'Write short sentences.',
      summary: 'Short sentences.',
    });
    await runtime.sync.edit({
      id: original.id,
      generation: original.generation,
      mode: 'append',
      markdown: `Original writing\n\n![Picture](${image.url})`,
      operationId: crypto.randomUUID(),
    });
    const tag = saveTag(runtime.store, {
      name: 'Keep',
      description: '',
      color: '#123456',
      projectId: null,
    });
    const sourceNote = runtime.store.getDocument(original.id).notes[0]!;
    for (const target of [
      { kind: 'document', id: original.id },
      { kind: 'note', id: sourceNote.id },
      { kind: 'image', id: image.id },
      { kind: 'metadata', id: 'cover' },
    ] satisfies import('../src/modules/tags/schema').TagTarget[]) {
      assignTag(runtime.store, original.id, {
        target,
        tagId: tag.id,
        applied: true,
      });
    }
    const copy = await duplicateDocument(
      runtime.store,
      runtime.sync,
      directory,
      original.id,
    );
    expect(copy.title).toBe('My article (copy)');
    expect(copy.instructions).toBe('Keep my intent');
    expect(copy.projectId).toBe(original.projectId);
    const copiedAssets = runtime.store.db
      .select()
      .from(assets)
      .where(eq(assets.documentId, copy.id))
      .all();
    expect(copiedAssets).toHaveLength(1);
    const url = `/api/assets/${copiedAssets[0]!.id}`;
    expect(documentTags(runtime.store, copy.id).assignments).toEqual(
      expect.arrayContaining([
        { kind: 'document', id: copy.id, tagId: tag.id },
        { kind: 'note', id: copy.notes[0]!.id, tagId: tag.id },
        { kind: 'image', id: copiedAssets[0]!.id, tagId: tag.id },
        { kind: 'metadata', id: 'cover', tagId: tag.id },
      ]),
    );

    expect(copy.metadata.cover).toEqual({
      type: 'image',
      value: { url, alt: 'Cover' },
    });
    expect(copy.notes[0]!.body).toContain(url);
    expect(copy.notes[0]!.id).not.toBe(
      runtime.store.getDocument(original.id).notes[0]!.id,
    );
    const content = await runtime.sync.read(copy.id, copy.generation);
    expect(content.markdown).toContain('Original writing');
    expect(content.markdown).toContain(url);
    expect(content.markdown).not.toContain(image.url);
    expect(
      readWritingStyle(runtime.store, { scope: 'document', id: copy.id })
        .specification,
    ).toBe('Write short sentences.');
    expect(copiedAssets[0]!.path).not.toBe(
      runtime.store.db
        .select()
        .from(assets)
        .where(eq(assets.id, image.id))
        .get()!.path,
    );
    expect((await readFile(copiedAssets[0]!.path)).length).toBeGreaterThan(0);
    await runtime.sync.edit({
      id: copy.id,
      generation: copy.generation,
      mode: 'append',
      markdown: 'Changed copy',
      operationId: crypto.randomUUID(),
    });
    expect(
      (await runtime.sync.read(original.id, original.generation)).markdown,
    ).toContain('Original writing');
  } finally {
    await runtime.close();
    await rm(directory, { recursive: true, force: true });
  }
});
