import { test, expect } from 'bun:test';
import { documentStatistics } from '../src/modules/documents/statistics';
import { createDocumentEditor } from '../src/modules/documents/schema';

test('statistics count visible writing across formatting, nested paragraphs and links without counting images or their alt text', () => {
  expect(
    documentStatistics([
      {
        type: 'p',
        children: [
          { text: 'Hello ', bold: true },
          { text: 'world. Another sentence!' },
        ],
      },
      {
        type: 'blockquote',
        children: [
          {
            type: 'p',
            children: [
              { text: 'Read ' },
              {
                type: 'a',
                url: 'https://example.com',
                children: [{ text: 'this link' }],
              },
              { text: '.' },
            ],
          },
          {
            type: 'p',
            children: [
              {
                type: 'a',
                url: 'https://example.com',
                children: [{ text: 'And this' }],
              },
              { text: '.' },
            ],
          },
        ],
      },
      {
        type: 'img',
        url: '/api/assets/123',
        alt: 'Do not count this image description.',
        children: [{ text: '' }],
      },
      { type: 'p', children: [{ text: '\u200b  ' }] },
    ]),
  ).toEqual({
    words: 9,
    sentences: 4,
    paragraphs: 3,
    links: 2,
    characters: 54,
  });
});

test('statistics support Unicode writing, unfinished sentences, and empty documents', () => {
  expect(documentStatistics([{ type: 'p', children: [{ text: '' }] }])).toEqual(
    { words: 0, sentences: 0, paragraphs: 0, links: 0, characters: 0 },
  );
  expect(
    documentStatistics([
      {
        type: 'p',
        children: [{ text: 'Grüße aus München. Ça va bien! Still writing' }],
      },
    ]),
  ).toEqual({
    words: 8,
    sentences: 3,
    paragraphs: 1,
    links: 0,
    characters: 44,
  });
});

test('statistics follow text edits, undo, and deletion of a link', () => {
  const editor = createDocumentEditor([
    { type: 'p', children: [{ text: 'First sentence.' }] },
  ]);
  expect(documentStatistics(editor.children).words).toBe(2);
  editor.tf.insertText(' More words.', { at: { path: [0, 0], offset: 15 } });
  expect(documentStatistics(editor.children)).toEqual({
    words: 4,
    sentences: 2,
    paragraphs: 1,
    links: 0,
    characters: 27,
  });
  editor.tf.undo();
  expect(documentStatistics(editor.children).words).toBe(2);
  editor.tf.insertNodes(
    { type: 'a', url: 'https://example.com', children: [{ text: 'Source' }] },
    { at: [0, 1] },
  );
  expect(documentStatistics(editor.children).links).toBe(1);
  editor.tf.removeNodes({ at: [0, 1] });
  expect(documentStatistics(editor.children).links).toBe(0);
});

test('characters include spaces, Unicode graphemes and links but exclude image descriptions', () => {
  expect(
    documentStatistics([
      { type: 'p', children: [{ text: ' A👩‍💻e\u0301 ' }] },
      {
        type: 'p',
        children: [
          {
            type: 'a',
            url: 'https://example.com',
            children: [{ text: 'link' }],
          },
        ],
      },
      {
        type: 'img',
        url: '/image.png',
        alt: 'Excluded',
        children: [{ text: '' }],
      },
    ]).characters,
  ).toBe(9);
});
