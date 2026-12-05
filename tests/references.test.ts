import { test, expect } from 'bun:test';
import { pageMetadata } from '../src/server/network';
import { createRuntime } from '../src/server/api';
import { savedReferenceSchema } from '../src/lib/api';

test('reference metadata prefers Open Graph and resolves relative icons', () => {
  const result = pageMetadata(
    '<html><head><title>Document title</title><meta property="og:title" content="Article &amp; ideas"><meta name="description" content="Useful background"><link rel="shortcut icon" href="/assets/icon.png"></head></html>',
    'https://writing.example/posts/one',
  );
  expect(result).toEqual({
    title: 'Article & ideas',
    description: 'Useful background',
    icon: 'https://writing.example/assets/icon.png',
  });
  expect(
    pageMetadata('<title>Plain title</title>', 'https://writing.example/post')
      .title,
  ).toBe('Plain title');
  expect(pageMetadata('', 'https://writing.example/post').title).toBe(
    'writing.example',
  );
  expect(
    pageMetadata(
      '<link rel="icon" href="javascript:alert(1)">',
      'https://writing.example/post',
    ).icon,
  ).toBe('https://writing.example/favicon.ico');
});

test('references accept only a URL, retain notes, and guard concurrent edits', async () => {
  const previous = process.env.UPSTREAM_TOKEN;
  process.env.UPSTREAM_TOKEN = 'reference-api-test';
  const runtime = createRuntime(':memory:');
  const document = runtime.store.createDocument();
  const call = (path: string, method: string, body: unknown) =>
    runtime.api(
      new Request(
        `https://writing.example/api/documents/${document.id}/references${path}`,
        {
          method,
          headers: {
            'x-schreibtisch-gate': 'reference-api-test',
            'content-type': 'application/json',
            origin: 'https://writing.example',
          },
          body: JSON.stringify(body),
        },
      ),
    );
  try {
    // Private URLs cannot be fetched, but a reference still saves without metadata.
    const response = await call('', 'POST', {
      url: 'http://127.0.0.1/source',
      notes: 'My research notes',
    });
    expect(response.status).toBe(201);
    const reference = savedReferenceSchema.parse(await response.json());
    expect(reference.title).toBe('127.0.0.1');
    expect(reference.notes).toBe('My research notes');
    expect(
      (
        await call(`/${reference.id}`, 'PATCH', {
          notes: 'Revised notes',
          baseNotes: 'My research notes',
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await call(`/${reference.id}`, 'PATCH', {
          notes: 'Stale notes',
          baseNotes: 'My research notes',
        })
      ).status,
    ).toBe(409);
    expect(runtime.store.getDocument(document.id).references[0]?.notes).toBe(
      'Revised notes',
    );
    const custom = await call('', 'POST', {
      url: 'http://127.0.0.1/another',
      title: 'Custom source title',
    });
    expect(savedReferenceSchema.parse(await custom.json()).title).toBe(
      'Custom source title',
    );
    expect(
      (await call('', 'POST', { url: 'javascript:alert(1)' })).status,
    ).toBe(400);
    expect(
      savedReferenceSchema.parse({
        id: 'legacy',
        url: 'https://writing.example',
        title: 'Old reference',
        excerpt: '',
      }).notes,
    ).toBe('');
  } finally {
    await runtime.close();
    if (previous === undefined) delete process.env.UPSTREAM_TOKEN;
    else process.env.UPSTREAM_TOKEN = previous;
  }
});
