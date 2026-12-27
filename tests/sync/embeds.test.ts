import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openStore } from '../../src/server/store';
import { createCollaboration } from '../../src/server/documents';
import { createRuntime } from '../../src/server/api';
import { readVersion } from '../../src/server/document-history';
import { bindDocument } from '../../src/modules/documents/binding';
import {
  createDocumentEditor,
  toMarkdown,
} from '../../src/modules/documents/schema';
import { insertDocumentEmbed } from '../../src/modules/documents/embeds';

const gistUrl = 'https://gist.github.com/octocat/6cad326836d38bd3a7ae';
const videoUrl = 'https://www.youtube.com/watch?v=M7lc1UVf-VE';

test('embeds survive a real Yjs commit and database restart', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'schreibtisch-embeds-'));
  const path = join(directory, 'test.sqlite');
  let store = openStore(path);
  const document = store.createDocument();
  let collaboration = createCollaboration(store);
  let direct = await collaboration.openDocument(document.id, 1);
  let binding = bindDocument(direct.document!);
  try {
    binding.editor.tf.insertText('Before embeds.', {
      at: { path: [0, 0], offset: 0 },
    });
    insertDocumentEmbed(binding.editor, videoUrl);
    insertDocumentEmbed(binding.editor, gistUrl);
    binding.editor.tf.insertText('After embeds.');
    binding.flush();
    collaboration.commit(direct.document!);
    binding.disconnect();
    await direct.disconnect();
    await collaboration.close();
    store.close();

    store = openStore(path);
    collaboration = createCollaboration(store);
    direct = await collaboration.openDocument(document.id, 1);
    binding = bindDocument(direct.document!);
    const body = binding.editor.children;
    expect(
      body
        .filter((node) => node.type === 'media_embed')
        .map((node) => node.url),
    ).toEqual([videoUrl, gistUrl]);
    const markdown = toMarkdown(binding.editor);
    expect(markdown).toContain('Before embeds.');
    expect(markdown).toContain('After embeds.');
    expect(markdown).toContain(gistUrl);
  } finally {
    binding.disconnect();
    await direct.disconnect();
    await collaboration.close();
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('runtime import, snapshots, restore, and Markdown export preserve embeds without fetching them', async () => {
  const previous = process.env.UPSTREAM_TOKEN;
  process.env.UPSTREAM_TOKEN = 'embed-export-test';
  const runtime = createRuntime(':memory:');
  const document = runtime.store.createDocument('Embeds');
  const editor = createDocumentEditor();
  insertDocumentEmbed(editor, videoUrl);
  insertDocumentEmbed(editor, gistUrl);
  const markdown = toMarkdown(editor);
  const append = (text: string, generation = 1) =>
    runtime.sync.edit({
      id: document.id,
      generation,
      mode: 'append',
      markdown: text,
      operationId: crypto.randomUUID(),
    });
  const download = (path: string) =>
    runtime.api(
      new Request(
        `https://writing.example/api/documents/${document.id}/${path}`,
        { headers: { 'x-schreibtisch-gate': 'embed-export-test' } },
      ),
    );
  try {
    await append(markdown);
    expect(
      runtime.store
        .readBody(document.id)
        .filter((node) => node.type === 'media_embed'),
    ).toHaveLength(2);
    const version = runtime.store.listVersions(document.id)[0]!;
    expect(
      readVersion(runtime.store, document.id, version.id).markdown,
    ).toContain(gistUrl);
    await append('Later changes.');
    const exported = await download('export');
    expect(exported.status).toBe(200);
    expect(exported.headers.get('content-type')).toContain('text/markdown');
    const text = await exported.text();
    expect(text).toContain(`[GitHub Gist](${gistUrl} "schreibtisch:embed")`);
    expect(text).toContain('Later changes.');
    expect(text).not.toContain('<iframe');
    expect(text).not.toContain('<script');
    const historical = await download(`versions/${version.id}/export`);
    expect(historical.status).toBe(200);
    const snapshot = await historical.text();
    expect(snapshot).toContain(videoUrl);
    expect(snapshot).not.toContain('Later changes.');
    await runtime.sync.restore(document.id, version.id, 1);
    expect(
      runtime.store
        .readBody(document.id)
        .filter((node) => node.type === 'media_embed'),
    ).toHaveLength(2);
  } finally {
    await runtime.close();
    if (previous === undefined) delete process.env.UPSTREAM_TOKEN;
    else process.env.UPSTREAM_TOKEN = previous;
  }
});
