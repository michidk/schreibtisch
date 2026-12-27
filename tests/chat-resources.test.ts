import { expect, test } from 'bun:test';
import {
  captureChatResources,
  chatResourcesSchema,
} from '../src/modules/documents/chat-resources';
import { createDocumentEditor } from '../src/modules/documents/schema';

test('resource snapshots retain link destinations across formatting and nested blocks and embed URLs', () => {
  const editor = createDocumentEditor([
    {
      type: 'p',
      children: [
        { text: 'Example: ' },
        {
          type: 'a',
          url: 'https://github.com/example/game?tab=readme#details',
          children: [{ text: 'Railroad ', bold: true }, { text: 'Tycoon' }],
        },
      ],
    },
    {
      type: 'media_embed',
      url: 'https://gist.github.com/octocat/6cad326836d38bd3a7ae',
      children: [{ text: '' }],
    },
    {
      type: 'media_embed',
      url: 'https://www.youtube.com/watch?v=M7lc1UVf-VE&t=42s',
      children: [{ text: '' }],
    },
  ]);
  const resources = captureChatResources(editor.children);
  expect(resources).toEqual({
    items: [
      {
        kind: 'link',
        label: 'Railroad Tycoon',
        url: 'https://github.com/example/game?tab=readme#details',
      },
      {
        kind: 'embed',
        label: '',
        url: 'https://gist.github.com/octocat/6cad326836d38bd3a7ae',
      },
      {
        kind: 'embed',
        label: '',
        url: 'https://www.youtube.com/watch?v=M7lc1UVf-VE&t=42s',
      },
    ],
    truncated: false,
  });
  expect(chatResourcesSchema.parse(resources)).toEqual(resources);
  const partial = captureChatResources(
    editor.api.fragment({
      anchor: { path: [0, 1, 0], offset: 5 },
      focus: { path: [0, 1, 1], offset: 3 },
    }),
  );
  expect(partial.items).toEqual([
    {
      kind: 'link',
      label: 'oad Tyc',
      url: 'https://github.com/example/game?tab=readme#details',
    },
  ]);
  expect(
    captureChatResources(
      editor.api.fragment({
        anchor: { path: [0, 0], offset: 0 },
        focus: { path: [0, 0], offset: 4 },
      }),
    ).items,
  ).toEqual([]);
});

test('resource snapshots bound payloads without silently cutting destination URLs', () => {
  const editor = createDocumentEditor([
    {
      type: 'p',
      children: [
        {
          type: 'a',
          url: 'https://example.com/' + 'a'.repeat(4096),
          children: [{ text: 'Too long' }],
        },
        ...Array.from({ length: 60 }, (_, index) => ({
          type: 'a',
          url: `https://example.com/${index}`,
          children: [{ text: 'Label'.repeat(200) }],
        })),
      ],
    },
  ]);
  const resources = captureChatResources(editor.children);
  expect(resources.items).toHaveLength(50);
  expect(resources.items[0]?.url).toBe('https://example.com/0');
  expect(resources.items[0]?.label).toHaveLength(500);
  expect(resources.truncated).toBe(true);
  expect(chatResourcesSchema.safeParse(resources).success).toBe(true);
});
