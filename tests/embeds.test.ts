import { expect, test } from 'bun:test';
import {
  embedMarkdownTitle,
  insertDocumentEmbed,
  parseEmbedUrl,
} from '../src/modules/documents/embeds';
import {
  createDocumentEditor,
  fromMarkdown,
  parseBody,
  toMarkdown,
} from '../src/modules/documents/schema';

const videoId = 'M7lc1UVf-VE';
const gistUrl = 'https://gist.github.com/octocat/6cad326836d38bd3a7ae';

test('normalizes supported YouTube URLs using the installed Plate video parser', () => {
  for (const url of [
    `https://www.youtube.com/watch?v=${videoId}&feature=shared`,
    `https://youtu.be/${videoId}`,
    `https://m.youtube.com/shorts/${videoId}`,
    `https://youtube.com/live/${videoId}`,
    `https://www.youtube.com/embed/${videoId}`,
    `https://www.youtube-nocookie.com/embed/${videoId}`,
  ]) {
    expect(parseEmbedUrl(url)).toMatchObject({
      provider: 'youtube',
      url: `https://www.youtube.com/watch?v=${videoId}`,
      frameUrl: `https://www.youtube-nocookie.com/embed/${videoId}`,
    });
  }
  const timed = parseEmbedUrl(` https://youtu.be/${videoId}?t=1m30s `);
  expect(timed?.provider === 'youtube' && timed.frameUrl).toEndWith(
    '?start=90',
  );
  expect(
    parseEmbedUrl(`https://youtube.com/watch?v=${videoId}&start=42`)?.url,
  ).toEndWith('&t=42s');
});

test('normalizes public gist URLs and strips irrelevant tracking and fragments', () => {
  expect(parseEmbedUrl(`${gistUrl}?utm_source=test#file-example-ts`)).toEqual({
    provider: 'gist',
    url: gistUrl,
    scriptUrl: `${gistUrl}.js`,
    label: 'GitHub Gist',
  });
});

test('rejects unsupported, executable, credentialed, spoofed, and malformed URLs', () => {
  for (const url of [
    'javascript:alert(1)',
    'data:text/html,test',
    'http://youtu.be/M7lc1UVf-VE',
    'https://youtube.com.evil.example/watch?v=M7lc1UVf-VE',
    'https://evil.youtube.com/watch?v=M7lc1UVf-VE',
    'https://www.youtube.com@evil.example/watch?v=M7lc1UVf-VE',
    'https://user:pass@youtube.com/watch?v=M7lc1UVf-VE',
    'https://youtu.be:8443/M7lc1UVf-VE',
    'https://youtu.be/invalid',
    'https://youtube.com/playlist?list=example',
    'https://gist.github.com.evil.example/octocat/6cad326836d38bd3a7ae',
    'https://gist.github.com/octocat',
    'https://gist.github.com/octocat/not-a-gist',
    'https://gist.github.com/octocat/6cad326836d38bd3a7ae/extra',
    'https://example.com',
    '<iframe src="https://youtu.be/M7lc1UVf-VE"></iframe>',
  ])
    expect(parseEmbedUrl(url)).toBeNull();
});

test('insertion reuses Plate media blocks and preserves surrounding text', () => {
  const editor = createDocumentEditor([
    { type: 'p', children: [{ text: 'Keep this paragraph.' }] },
    { type: 'p', children: [{ text: 'And the next one.' }] },
  ]);
  editor.tf.select({ path: [0, 0], offset: 5 });
  insertDocumentEmbed(editor, gistUrl);
  expect(editor.children.some((node) => node.type === 'media_embed')).toBe(
    true,
  );
  expect(toMarkdown(editor)).toContain('Keep this paragraph.');
  expect(toMarkdown(editor)).toContain('And the next one.');
  expect(
    editor.api.isVoid(
      editor.children.find((node) => node.type === 'media_embed')!,
    ),
  ).toBe(true);
  expect(() => insertDocumentEmbed(editor, 'https://example.com')).toThrow(
    'YouTube',
  );
});

test('repeated video insertion preserves timestamps and assigns unique block identities', () => {
  const editor = createDocumentEditor();
  insertDocumentEmbed(editor, `https://youtu.be/${videoId}?t=90`);
  insertDocumentEmbed(editor, `https://youtu.be/${videoId}?t=90`);
  const embeds = editor.children.filter((node) => node.type === 'media_embed');
  expect(embeds).toHaveLength(2);
  expect(embeds[0]?.url).toBe(
    `https://www.youtube.com/watch?v=${videoId}&t=90s`,
  );
  expect(embeds[0]?.id).not.toBe(embeds[1]?.id);
});

test('embedding from a code block inserts outside it and leaves a writable paragraph', () => {
  const editor = createDocumentEditor([
    {
      type: 'code_block',
      children: [{ type: 'code_line', children: [{ text: 'Keep this code' }] }],
    },
  ]);
  editor.tf.select({ path: [0, 0, 0], offset: 4 });
  insertDocumentEmbed(editor, gistUrl);
  expect(editor.children.map((node) => node.type)).toEqual([
    'code_block',
    'media_embed',
    'p',
  ]);
  editor.tf.insertText('Continue writing.');
  expect(editor.api.string([2])).toBe('Continue writing.');
  expect(editor.api.string([0])).toBe('Keep this code');
});

test('insertion and removal participate in the editor undo history', () => {
  const editor = createDocumentEditor([
    { type: 'p', children: [{ text: 'Keep this' }] },
  ]);
  insertDocumentEmbed(editor, gistUrl);
  editor.tf.undo();
  expect(editor.children.map((node) => node.type)).toEqual(['p']);
  expect(editor.api.string([0])).toBe('Keep this');
  editor.tf.redo();
  expect(editor.children[1]?.type).toBe('media_embed');
  editor.tf.withNewBatch(() => editor.tf.removeNodes({ at: [1] }));
  expect(editor.children.some((node) => node.type === 'media_embed')).toBe(
    false,
  );
  editor.tf.undo();
  expect(editor.children[1]?.type).toBe('media_embed');
});

test('saved insertion ranges follow edits made while the embed dialog is open', () => {
  const editor = createDocumentEditor([
    { type: 'p', children: [{ text: 'Original paragraph.' }] },
  ]);
  editor.tf.select({ path: [0, 0], offset: 5 });
  const saved = editor.api.rangeRef(editor.selection!);
  editor.tf.insertNodes(
    { type: 'p', children: [{ text: 'New paragraph before it.' }] },
    { at: [0] },
  );
  editor.tf.select(saved.unref()!);
  insertDocumentEmbed(editor, gistUrl);
  expect(editor.api.string([1])).toBe('Original paragraph.');
  expect(editor.children[2]?.url).toBe(gistUrl);
});

test('JSON and Markdown round trips retain embeds and ordinary links stay ordinary', () => {
  const original = createDocumentEditor([
    {
      type: 'media_embed',
      url: `https://youtu.be/${videoId}?t=30`,
      children: [{ text: '' }],
    },
    { type: 'media_embed', url: gistUrl, children: [{ text: '' }] },
  ]);
  const restored = createDocumentEditor(
    parseBody(JSON.parse(JSON.stringify(original.children))),
  );
  const markdown = toMarkdown(restored);
  expect(markdown).toContain(
    `[YouTube video](https://www.youtube.com/watch?v=${videoId}\\&t=30s "${embedMarkdownTitle}")`,
  );
  expect(markdown).toContain(
    `[GitHub Gist](${gistUrl} "${embedMarkdownTitle}")`,
  );
  expect(markdown).not.toContain('<media_embed');
  const imported = fromMarkdown(markdown);
  expect(imported.filter((node) => node.type === 'media_embed')).toHaveLength(
    2,
  );
  expect(toMarkdown(createDocumentEditor(imported))).toBe(markdown);
  expect(fromMarkdown(`[Ordinary](${gistUrl})`)[0]?.type).toBe('p');
  expect(
    fromMarkdown(
      `\`\`\`md\n[GitHub Gist](${gistUrl} "${embedMarkdownTitle}")\n\`\`\``,
    )[0]?.type,
  ).toBe('code_block');
  expect(
    fromMarkdown(
      `[Unsupported](https://example.com "${embedMarkdownTitle}")`,
    )[0]?.type,
  ).toBe('p');
});
