import { test, expect } from 'bun:test';
import { createRuntime } from '../src/server/api';
import { readVersion } from '../src/server/document-history';
import { versionDetailSchema } from '../src/lib/api';

test('history exposes immutable snapshots and their preceding version, including timestamps that tie', async () => {
  const runtime = createRuntime(':memory:');
  const document = runtime.store.createDocument();
  const edit = (markdown: string) =>
    runtime.sync.edit({
      id: document.id,
      generation: 1,
      mode: 'append',
      markdown,
      operationId: crypto.randomUUID(),
    });
  try {
    await edit('First paragraph.');
    const first = runtime.store.listVersions(document.id)[0]!;
    await edit('Second paragraph with **formatting**.');
    const second = runtime.store.listVersions(document.id)[0]!;
    runtime.store.sqlite.run(
      'UPDATE versions SET createdAt = 123 WHERE documentId = ?',
      [document.id],
    );
    const list = runtime.store.listVersions(document.id);
    expect(list[0]?.id).toBe(second.id);
    const detail = versionDetailSchema.parse(
      readVersion(runtime.store, document.id, second.id),
    );
    expect(detail.markdown).toContain('Second paragraph with **formatting**.');
    expect(detail.previous?.id).toBe(first.id);
    expect(detail.previous?.markdown).toContain('First paragraph.');
    expect(detail.previous?.markdown).not.toContain('Second paragraph');
    const earliest = readVersion(runtime.store, document.id, list.at(-1)!.id);
    expect(earliest.previous).toBeNull();
    expect(earliest.markdown.trim()).toBe('');
    expect(() =>
      readVersion(runtime.store, runtime.store.createDocument().id, second.id),
    ).toThrow('Version not found');
    expect(() => readVersion(runtime.store, document.id, 'missing')).toThrow(
      'Version not found',
    );
    const before = await runtime.sync.read(document.id, 1);
    readVersion(runtime.store, document.id, first.id);
    expect((await runtime.sync.read(document.id, 1)).markdown).toBe(
      before.markdown,
    );
    await runtime.sync.restore(document.id, first.id, 1);
    expect((await runtime.sync.read(document.id, 2)).markdown).toContain(
      'First paragraph.',
    );
    expect((await runtime.sync.read(document.id, 2)).markdown).not.toContain(
      'Second paragraph',
    );
    expect(
      runtime.store
        .listVersions(document.id)
        .some(
          (version) =>
            readVersion(runtime.store, document.id, version.id).markdown ===
            before.markdown,
        ),
    ).toBe(true);
  } finally {
    await runtime.close();
  }
});

test('version detail API authenticates and enforces document ownership', async () => {
  const previous = process.env.UPSTREAM_TOKEN;
  process.env.UPSTREAM_TOKEN = 'history-test';
  const runtime = createRuntime(':memory:');
  const document = runtime.store.createDocument();
  const version = runtime.store.listVersions(document.id)[0]!;
  const call = (id: string, versionId: string, authenticated = true) =>
    runtime.api(
      new Request(
        `https://writing.example/api/documents/${id}/versions/${versionId}`,
        {
          headers: authenticated
            ? { 'x-schreibtisch-gate': 'history-test' }
            : {},
        },
      ),
    );
  try {
    expect((await call(document.id, version.id, false)).status).toBe(401);
    const response = await call(document.id, version.id);
    expect(response.status).toBe(200);
    expect(versionDetailSchema.parse(await response.json()).id).toBe(
      version.id,
    );
    expect(
      (await call(runtime.store.createDocument().id, version.id)).status,
    ).toBe(404);
    expect((await call(document.id, 'missing')).status).toBe(404);
  } finally {
    await runtime.close();
    if (previous === undefined) delete process.env.UPSTREAM_TOKEN;
    else process.env.UPSTREAM_TOKEN = previous;
  }
});
