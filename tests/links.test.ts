import { expect, test } from 'bun:test';
import {
  createDocumentEditor,
  toMarkdown,
} from '../src/modules/documents/schema';
import {
  applyLink,
  captureLink,
  linkUrl,
} from '../src/modules/documents/links';

function selected() {
  const editor = createDocumentEditor([
    {
      type: 'p',
      children: [
        { text: 'Read ' },
        { text: 'my article', bold: true },
        { text: ' today.' },
      ],
    },
  ]);
  editor.tf.select({
    anchor: { path: [0, 1], offset: 0 },
    focus: { path: [0, 1], offset: 10 },
  });
  return editor;
}
test('link insertion preserves selected wording and formatting and exports Markdown', () => {
  const editor = selected();
  const passage = captureLink(editor)!;
  applyLink(editor, passage, 'example.com/post');
  expect(editor.api.string([0])).toBe('Read my article today.');
  expect(toMarkdown(editor)).toContain('https://example.com/post');
  expect(toMarkdown(editor)).toContain('**my article**');
  passage.range.unref();
  editor.tf.select({ path: [0, 1, 0], offset: 2 });
  const existing = captureLink(editor)!;
  expect(existing.url).toBe('https://example.com/post');
  applyLink(editor, existing, 'https://example.com/updated');
  expect(toMarkdown(editor)).toContain('https://example.com/updated');
  applyLink(editor, existing, null);
  expect(toMarkdown(editor)).not.toContain('https://');
  expect(editor.api.string([0])).toBe('Read my article today.');
  existing.range.unref();
});
test('link selection follows surrounding edits but refuses to overwrite changed text', () => {
  const editor = selected();
  const passage = captureLink(editor)!;
  editor.tf.insertText('New: ', { at: { path: [0, 0], offset: 0 } });
  applyLink(editor, passage, 'https://example.com');
  expect(editor.api.string([0])).toBe('New: Read my article today.');
  passage.range.unref();
  const other = selected();
  const stale = captureLink(other)!;
  other.tf.insertText('different', { at: other.selection! });
  expect(() => applyLink(other, stale, 'https://example.com')).toThrow(
    'changed',
  );
  stale.range.unref();
});
test('link addresses reject executable protocols and accept web, email and document links', () => {
  expect(linkUrl(' example.com ')).toBe('https://example.com');
  expect(linkUrl('mailto:hello@example.com')).toBe('mailto:hello@example.com');
  expect(linkUrl('/about')).toBe('/about');
  expect(linkUrl('#section')).toBe('#section');
  for (const unsafe of [
    'javascript:alert(1)',
    'data:text/html,test',
    'not a link',
    '//example.com',
  ])
    expect(() => linkUrl(unsafe)).toThrow();
});
