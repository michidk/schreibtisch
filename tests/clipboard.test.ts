import { expect, test, beforeAll, afterAll } from 'bun:test';
import { parseHTML } from 'linkedom';
import { prepareClipboardHTML } from '../src/modules/documents/clipboard';
import {
  createDocumentEditor,
  toMarkdown,
  parseBody,
} from '../src/modules/documents/schema';

const dom = parseHTML('<html><body></body></html>');
const descriptors = new Map<string, PropertyDescriptor | undefined>();
beforeAll(() => {
  for (const key of ['Node', 'HTMLElement', 'Element']) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      configurable: true,
      value: Reflect.get(dom.window, key),
    });
  }
});
afterAll(() => {
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

test('web paste retains semantic formatting and resolves lazy image sources', () => {
  const html =
    '<!--SourceURL:https://example.com/blog/post--><html><body><h2>Heading</h2><p><strong>Bold</strong> <em>Italic</em> <a href="https://example.com">Source</a></p><img src="placeholder.gif" data-src="../image.png" alt="Diagram"></body></html>';
  const { document } = parseHTML(html);
  const prepared = prepareClipboardHTML(html, document);
  expect(prepared).toContain('<strong>Bold</strong>');
  expect(prepared).toContain('src="https://example.com/image.png"');
  const editor = createDocumentEditor();
  const value = editor.api.html.deserialize({ element: document.body });
  expect(value).toContainEqual({ type: 'h2', children: [{ text: 'Heading' }] });
  expect(JSON.stringify(value)).toContain('"bold":true');
  expect(JSON.stringify(value)).toContain('"italic":true');
  expect(JSON.stringify(value)).toContain('https://example.com/image.png');
  const imported = createDocumentEditor(parseBody(value));
  expect(toMarkdown(imported)).toContain('**Bold**');
  expect(toMarkdown(imported)).toContain('![Diagram]');
});

test('responsive image fallback uses a full source and strips active clipboard content', () => {
  const { document } = parseHTML(
    '<html><body><script>alert(1)</script><picture><source srcset="https://cdn.example/a.png 1x, https://cdn.example/b.png 2x"><img src="https://cdn.example/pixel.gif"></picture></body></html>',
  );
  const html = prepareClipboardHTML('', document);
  expect(html).toContain('src="https://cdn.example/b.png"');
  expect(html).not.toContain('<script');
});

test('pasted HTML tables retain editable header and body cells', () => {
  const { document } = parseHTML(
    '<html><body><table><thead><tr><th>Approach</th><th>Benefit</th></tr></thead><tbody><tr><td>Source port</td><td><strong>Native</strong> support</td></tr></tbody></table></body></html>',
  );
  prepareClipboardHTML('', document);
  const editor = createDocumentEditor();
  const value = editor.api.html.deserialize({ element: document.body });
  expect(value[0]).toMatchObject({
    type: 'table',
    children: [
      { type: 'tr', children: [{ type: 'th' }, { type: 'th' }] },
      { type: 'tr', children: [{ type: 'td' }, { type: 'td' }] },
    ],
  });
  const markdown = toMarkdown(createDocumentEditor(parseBody(value)));
  expect(markdown).toContain('| Approach');
  expect(markdown).toContain('**Native**');
  expect(markdown).toContain('support');
});

test('HTML media import allowlists supported providers instead of trusting arbitrary iframe sources', () => {
  const { document } = parseHTML(
    '<html><body><iframe src="https://www.youtube-nocookie.com/embed/M7lc1UVf-VE"></iframe><iframe src="https://evil.example/frame"></iframe><iframe src="javascript:alert(1)"></iframe></body></html>',
  );
  const editor = createDocumentEditor();
  const body = editor.api.html.deserialize({ element: document.body });
  expect(body.filter((node) => node.type === 'media_embed')).toEqual([
    {
      type: 'media_embed',
      url: 'https://www.youtube.com/watch?v=M7lc1UVf-VE',
      children: [{ text: '' }],
    },
  ]);
});
