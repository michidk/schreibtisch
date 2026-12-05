import { expect, test } from 'bun:test';
import {
  createDocumentEditor,
  toMarkdown,
} from '../src/modules/documents/schema';
import { formatSelection } from '../src/modules/documents/editor-commands';

test('palette formatting uses the saved selection after typing before it', () => {
  const editor = createDocumentEditor([
    { type: 'p', children: [{ text: 'Keep these words intact.' }] },
  ]);
  editor.tf.select({
    anchor: { path: [0, 0], offset: 5 },
    focus: { path: [0, 0], offset: 16 },
  });
  const saved = editor.api.rangeRef(editor.selection!);
  editor.tf.insertText('New: ', { at: { path: [0, 0], offset: 0 } });
  editor.tf.select(saved.unref()!);
  formatSelection(editor, 'bold');
  expect(toMarkdown(editor)).toContain('New: Keep **these words** intact.');
});
test('palette block and list commands toggle using Plate transforms and preserve content', () => {
  const editor = createDocumentEditor([
    { type: 'p', children: [{ text: 'An idea' }] },
  ]);
  editor.tf.select({ path: [0, 0], offset: 2 });
  formatSelection(editor, 'h2');
  expect(toMarkdown(editor)).toContain('## An idea');
  formatSelection(editor, 'p');
  expect(editor.children[0]!.type).toBe('p');
  formatSelection(editor, 'bullets');
  expect(editor.children[0]!.listStyleType).toBe('disc');
  formatSelection(editor, 'bullets');
  expect(editor.children[0]!.listStyleType).toBeUndefined();
  formatSelection(editor, 'code-block');
  expect(editor.children[0]!.type).toBe('code_block');
  formatSelection(editor, 'p');
  expect(editor.children[0]!.type).toBe('p');
  expect(editor.api.string([0])).toBe('An idea');
});
