import { expect, test } from 'bun:test';
import {
  BaseCodeBlockPlugin,
  codeBlockToDecorations,
} from '@platejs/code-block';
import type { TCodeBlockElement } from 'platejs';
import {
  createDocumentEditor,
  fromMarkdown,
  parseBody,
  toMarkdown,
} from '../src/modules/documents/schema';
import { formatSelection } from '../src/modules/documents/editor-commands';
import { codeLanguageOptions } from '../src/modules/documents/code-blocks';

test('language choices have unique values and one plain-text option', () => {
  expect(new Set(codeLanguageOptions.map((option) => option.value)).size).toBe(
    codeLanguageOptions.length,
  );
  expect(
    codeLanguageOptions.filter((option) => option.value === 'plaintext'),
  ).toEqual([{ value: 'plaintext', label: 'Plain text' }]);
});

test('Enter keeps code on separate lines in one block, including blank lines', () => {
  const editor = createDocumentEditor([
    { type: 'p', children: [{ text: 'const first = 1;' }] },
  ]);
  editor.tf.select(editor.api.end([0])!);
  formatSelection(editor, 'code-block');
  editor.tf.insertBreak();
  editor.tf.insertText('const second = 2;');
  editor.tf.insertBreak();
  editor.tf.insertBreak();
  editor.tf.insertText('return first + second;');
  expect(editor.children).toHaveLength(1);
  expect(editor.children[0]).toMatchObject({
    type: 'code_block',
    children: [
      { type: 'code_line', children: [{ text: 'const first = 1;' }] },
      { type: 'code_line', children: [{ text: 'const second = 2;' }] },
      { type: 'code_line', children: [{ text: '' }] },
      { type: 'code_line', children: [{ text: 'return first + second;' }] },
    ],
  });
});

test('multiline fenced code retains its language and exact content through storage and Markdown', () => {
  const code =
    'const url = "https://example.com/' +
    'long-path/'.repeat(60) +
    '";\n\n  console.log(url);';
  const value = fromMarkdown('```typescript\n' + code + '\n```');
  const editor = createDocumentEditor(
    parseBody(JSON.parse(JSON.stringify(value))),
  );
  const exported = toMarkdown(editor);
  expect(exported).toContain('```typescript\n' + code + '\n```');
  expect(fromMarkdown(exported)).toEqual(value);
});

test('code blocks have language-aware syntax decorations without persisting token marks', () => {
  const block = {
    type: 'code_block',
    lang: 'javascript',
    children: [
      { type: 'code_line', children: [{ text: 'const answer = 42;' }] },
      { type: 'code_line', children: [{ text: 'console.log("hello");' }] },
    ],
  } satisfies TCodeBlockElement;
  const editor = createDocumentEditor([block]);
  expect(editor.getOptions(BaseCodeBlockPlugin).lowlight).toBeTruthy();
  const decorations = [
    ...codeBlockToDecorations(editor, [block, [0]]).values(),
  ].flat();
  const classes = decorations
    .map((range) => ('className' in range ? String(range.className) : ''))
    .join(' ');
  expect(classes).toContain('hljs-keyword');
  expect(classes).toContain('hljs-string');
  expect(decorations.some((range) => range.anchor.path[1] === 1)).toBe(true);
  expect(JSON.stringify(editor.children)).not.toContain('hljs-');
  editor.tf.setNodes({ lang: 'plaintext' }, { at: [0] });
  expect(toMarkdown(editor)).toContain('```plaintext');
  expect(
    [
      ...codeBlockToDecorations(editor, [
        { ...block, lang: 'plaintext' },
        [0],
      ]).values(),
    ].flat(),
  ).toHaveLength(0);
});
