import { test, expect } from 'bun:test';
import { documentResources } from '../src/modules/documents/resources';
import { createDocumentEditor } from '../src/modules/documents/schema';

test('resource inventory lists every link occurrence and image in document order, including nested blocks', () => {
  const resources = documentResources([
    {
      type: 'blockquote',
      children: [
        {
          type: 'p',
          children: [
            { text: 'See ' },
            {
              type: 'a',
              url: 'https://example.com',
              children: [{ text: 'a ', bold: true }, { text: 'source' }],
            },
            {
              type: 'a',
              url: 'https://example.com',
              children: [{ text: 'again' }],
            },
          ],
        },
      ],
    },
    {
      type: 'img',
      url: '/api/assets/one',
      alt: 'Description',
      children: [{ text: '' }],
    },
    {
      type: 'img',
      url: '/api/assets/two',
      alt: '   ',
      children: [{ text: '' }],
    },
    {
      type: 'img',
      url: '/api/assets/three',
      caption: [{ text: 'Older description' }],
      children: [{ text: '' }],
    },
  ]);
  expect(resources.links).toEqual([
    { path: [0, 0, 1], url: 'https://example.com', text: 'a source' },
    { path: [0, 0, 2], url: 'https://example.com', text: 'again' },
  ]);
  expect(resources.images.map((image) => image.alt)).toEqual([
    'Description',
    '   ',
    'Older description',
  ]);
  expect(resources.images.filter((image) => !image.alt.trim())).toHaveLength(1);
});

test('resource inventory follows alt edits, image deletion and undo without a server round trip', () => {
  const editor = createDocumentEditor([
    { type: 'img', url: '/api/assets/one', children: [{ text: '' }] },
  ]);
  expect(documentResources(editor.children).images[0]?.alt).toBe('');
  editor.tf.setNodes({ alt: 'A new description' }, { at: [0] });
  expect(documentResources(editor.children).images[0]?.alt).toBe(
    'A new description',
  );
  editor.tf.removeNodes({ at: [0] });
  expect(documentResources(editor.children).images).toHaveLength(0);
  editor.tf.undo();
  expect(documentResources(editor.children).images).toHaveLength(1);
});
