import { test, expect } from 'bun:test';
import {
  createDocumentEditor,
  toMarkdown,
} from '../src/modules/documents/schema';
import { appendResource } from '../src/modules/documents/append-resource';
import { documentResources } from '../src/modules/documents/resources';

test('adding a link appends without replacing the current selection and can be undone', () => {
  const editor = createDocumentEditor([
    { type: 'p', children: [{ text: 'Keep my writing.' }] },
  ]);
  editor.tf.select({
    anchor: { path: [0, 0], offset: 0 },
    focus: { path: [0, 0], offset: 8 },
  });
  appendResource(editor, { kind: 'link', url: 'example.com', text: 'Source' });
  expect(toMarkdown(editor)).toContain('Keep my writing.');
  expect(documentResources(editor.children).links[0]).toMatchObject({
    url: 'https://example.com',
    text: 'Source',
  });
  editor.tf.undo();
  expect(documentResources(editor.children).links).toHaveLength(0);
  expect(toMarkdown(editor)).toContain('Keep my writing.');
});

test('adding an image preserves its description and gives the author a paragraph after it', () => {
  const editor = createDocumentEditor([
    { type: 'p', children: [{ text: 'Existing article' }] },
  ]);
  appendResource(editor, {
    kind: 'image',
    image: { url: '/api/assets/12345678-abcd', alt: 'A diagram' },
  });
  expect(documentResources(editor.children).images[0]).toMatchObject({
    url: '/api/assets/12345678-abcd',
    alt: 'A diagram',
  });
  expect(editor.children.at(-1)?.type).toBe('p');
  expect(toMarkdown(editor)).toContain('Existing article');
  expect(toMarkdown(editor)).toContain('![A diagram]');
});

test('invalid links and images are rejected before modifying the document', () => {
  const editor = createDocumentEditor([
    { type: 'p', children: [{ text: 'Original' }] },
  ]);
  const before = JSON.stringify(editor.children);
  expect(() =>
    appendResource(editor, {
      kind: 'link',
      url: 'javascript:alert(1)',
      text: 'Invalid',
    }),
  ).toThrow();
  expect(() =>
    appendResource(editor, {
      kind: 'image',
      image: { url: 'https://other.example/image.png', alt: '' },
    }),
  ).toThrow();
  expect(JSON.stringify(editor.children)).toBe(before);
});

test('adding a link at the cursor inserts it below the current block', () => {
  const editor = createDocumentEditor([
    { type: 'p', children: [{ text: 'First' }] },
    { type: 'p', children: [{ text: 'Last' }] },
  ]);
  editor.tf.select({ path: [0, 0], offset: 2 });
  appendResource(editor, { kind: 'link', url: 'example.com', text: '' }, true);
  expect(editor.children.map((node) => editor.api.string(node))).toEqual([
    'First',
    'https://example.com',
    'Last',
  ]);
});
