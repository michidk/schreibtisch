import { expect, test } from 'bun:test';
import {
  createDocumentEditor,
  fromMarkdown,
  parseBody,
  toMarkdown,
} from '../src/modules/documents/schema';

const markdown = `Before the table.

| Approach | Advantages | Disadvantages |
| --- | --- | --- |
| Disassembly | **Actual** instructions | Low-level |
| Source port | [Native support](https://example.com) | Needs source |

After the table.`;

test('document Markdown imports tables as editable rows and cells', () => {
  const value = fromMarkdown(markdown);
  const table = value.find((node) => node.type === 'table');
  expect(table).toBeDefined();
  expect(table?.children).toHaveLength(3);
  expect(table?.children[0]).toMatchObject({
    type: 'tr',
    children: [
      {
        type: 'th',
        children: [{ type: 'p', children: [{ text: 'Approach' }] }],
      },
      { type: 'th' },
      { type: 'th' },
    ],
  });
  expect(table?.children[1]).toMatchObject({
    type: 'tr',
    children: [{ type: 'td' }, { type: 'td' }, { type: 'td' }],
  });
  expect(JSON.stringify(table)).toContain('"bold":true');
  expect(JSON.stringify(table)).toContain('https://example.com');
  expect(value[0]).toMatchObject({ type: 'p' });
  expect(value.at(-1)).toMatchObject({ type: 'p' });
});

test('document tables survive persistence and Markdown export round trips', () => {
  const value = fromMarkdown(markdown);
  const stored = parseBody(JSON.parse(JSON.stringify(value)));
  const exported = toMarkdown(createDocumentEditor(stored));
  expect(exported).toContain('| Approach');
  expect(exported).toContain('**Actual**');
  expect(exported).toContain('[Native support](https://example.com)');
  expect(fromMarkdown(exported)).toEqual(value);
});

test('a pipe in ordinary prose does not become a table', () => {
  expect(fromMarkdown('Use A | B when either works.')).toEqual([
    { type: 'p', children: [{ text: 'Use A | B when either works.' }] },
  ]);
});
