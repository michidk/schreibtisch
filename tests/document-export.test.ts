import { test, expect } from 'bun:test';
import { mkdtemp, rm, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { createRuntime } from '../src/server/api';
import { saveImage } from '../src/server/image-import';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
  'base64',
);

test('current and historical exports bundle only their referenced images and rewrite image links', async () => {
  const previous = process.env.UPSTREAM_TOKEN;
  process.env.UPSTREAM_TOKEN = 'export-test';
  const directory = await mkdtemp(join(tmpdir(), 'schreibtisch-export-'));
  const runtime = createRuntime(':memory:');
  const document = runtime.store.createDocument('Grüße');
  const call = (path: string, authenticated = true) =>
    runtime.api(
      new Request(
        `https://writing.example/api/documents/${document.id}/${path}`,
        {
          headers: authenticated
            ? { 'x-schreibtisch-gate': 'export-test' }
            : {},
        },
      ),
    );
  const append = (markdown: string) =>
    runtime.sync.edit({
      id: document.id,
      generation: 1,
      mode: 'append',
      markdown,
      operationId: crypto.randomUUID(),
    });
  try {
    const first = await saveImage(
      runtime.store,
      directory,
      document.id,
      png,
      'First',
    );
    const second = await saveImage(
      runtime.store,
      directory,
      document.id,
      png,
      'Second',
    );
    await append(
      `First version.\n\n![First](${first.url})\n\n![Repeated](${first.url})`,
    );
    const snapshot = runtime.store.listVersions(document.id)[0]!;
    await append(`Later text.\n\n![Second](${second.url})`);
    const current = await call('export');
    expect(current.status).toBe(200);
    expect(current.headers.get('content-type')).toBe('application/zip');
    expect(current.headers.get('content-disposition')).toContain(
      'filename*=UTF-8',
    );
    const bundle = unzipSync(new Uint8Array(await current.arrayBuffer()));
    expect(
      Object.keys(bundle).filter((path) => path.startsWith('images/')),
    ).toHaveLength(2);
    const markdown = strFromU8(bundle['Grüße.md']!);
    expect(markdown).toContain('Later text.');
    expect(markdown).not.toContain('/api/assets/');
    expect(markdown).toContain('![First](images/image-1.png)');
    expect(markdown).toContain('![Repeated](images/image-1.png)');
    expect(Buffer.from(bundle['images/image-1.png']!)).toEqual(png);
    const historical = await call(`versions/${snapshot.id}/export`);
    expect(historical.status).toBe(200);
    const old = unzipSync(new Uint8Array(await historical.arrayBuffer()));
    expect(
      Object.keys(old).filter((path) => path.startsWith('images/')),
    ).toHaveLength(1);
    const oldMarkdown = strFromU8(
      Object.entries(old).find(([path]) => path.endsWith('.md'))![1],
    );
    expect(oldMarkdown).toContain('First version.');
    expect(oldMarkdown).not.toContain('Later text.');
    expect((await call(`versions/${snapshot.id}/export`, false)).status).toBe(
      401,
    );
    const other = runtime.store.createDocument();
    const wrongVersion = runtime.store.listVersions(other.id)[0]!;
    expect((await call(`versions/${wrongVersion.id}/export`)).status).toBe(404);
    await unlink(join(directory, 'assets', first.id));
    const missing = await call('export');
    expect(missing.status).toBe(422);
    expect(await missing.json()).toMatchObject({
      error: expect.stringContaining('Could not include image'),
    });
  } finally {
    await runtime.close();
    await rm(directory, { recursive: true, force: true });
    if (previous === undefined) delete process.env.UPSTREAM_TOKEN;
    else process.env.UPSTREAM_TOKEN = previous;
  }
});

test('text-only export stays Markdown and embedded data images become portable files', async () => {
  const previous = process.env.UPSTREAM_TOKEN;
  process.env.UPSTREAM_TOKEN = 'export-test';
  const runtime = createRuntime(':memory:');
  const document = runtime.store.createDocument('Text');
  const call = () =>
    runtime.api(
      new Request(
        `https://writing.example/api/documents/${document.id}/export`,
        { headers: { 'x-schreibtisch-gate': 'export-test' } },
      ),
    );
  try {
    await runtime.sync.edit({
      id: document.id,
      generation: 1,
      mode: 'append',
      markdown: 'Just **text**.',
      operationId: crypto.randomUUID(),
    });
    const text = await call();
    expect(text.headers.get('content-type')).toContain('text/markdown');
    expect(await text.text()).toContain('Just **text**.');
    await runtime.sync.edit({
      id: document.id,
      generation: 1,
      mode: 'append',
      markdown: `![Embedded](data:image/png;base64,${png.toString('base64')})`,
      operationId: crypto.randomUUID(),
    });
    const response = await call();
    expect(response.status).toBe(200);
    const bundle = unzipSync(new Uint8Array(await response.arrayBuffer()));
    expect(Buffer.from(bundle['images/image-1.png']!)).toEqual(png);
    expect(strFromU8(bundle['Text.md']!)).toContain(
      '![Embedded](images/image-1.png)',
    );
  } finally {
    await runtime.close();
    if (previous === undefined) delete process.env.UPSTREAM_TOKEN;
    else process.env.UPSTREAM_TOKEN = previous;
  }
});
