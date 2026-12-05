import { refinementDecorations } from '../src/modules/documents/refinement-diff';
import { expect, test } from 'bun:test';
import { createDocumentEditor } from '../src/modules/documents/schema';
import {
  applyRefinement,
  capturePassage,
} from '../src/modules/documents/refinement';

const selectedEditor = () => {
  const editor = createDocumentEditor([
    { type: 'p', children: [{ text: 'Keep this bad grammar ending.' }] },
  ]);
  editor.tf.select({
    anchor: { path: [0, 0], offset: 10 },
    focus: { path: [0, 0], offset: 21 },
  });
  return editor;
};
test('refinement follows the selected passage when surrounding text changes', () => {
  const editor = selectedEditor();
  const passage = capturePassage(editor)!;
  expect(passage.text).toBe('bad grammar');
  editor.tf.insertText('Prefix: ', { at: { path: [0, 0], offset: 0 } });
  applyRefinement(editor, passage, 'good grammar');
  expect(editor.api.string([0])).toBe('Prefix: Keep this good grammar ending.');
});
test('refinement refuses to replace a passage that was edited while AI was running', () => {
  const editor = selectedEditor();
  const passage = capturePassage(editor)!;
  editor.tf.insertText('different', { at: editor.selection! });
  expect(() => applyRefinement(editor, passage, 'good grammar')).toThrow(
    'changed',
  );
  expect(editor.api.string([0])).toBe('Keep this different ending.');
  passage.range.unref();
});

test('inline diff marks only changed words and never changes saved text', () => {
  const editor = selectedEditor();
  const passage = capturePassage(editor)!;
  const preview = { passage, text: 'good grammar' };
  const decorations = refinementDecorations(
    editor,
    [editor.children[0]!.children[0]!, [0, 0]],
    preview,
  );
  expect(
    decorations.some(
      (range) =>
        range.revisionRemoved &&
        range.anchor.offset === 10 &&
        range.focus.offset === 13,
    ),
  ).toBe(true);
  expect(decorations.some((range) => range.revisionBefore === 'good')).toBe(
    true,
  );
  expect(editor.api.string([0])).toBe('Keep this bad grammar ending.');
  passage.range.unref();
});

test('inline diff supports an insertion at the end and reversed selection', () => {
  const editor = selectedEditor();
  const selection = editor.selection!;
  editor.tf.select({ anchor: selection.focus, focus: selection.anchor });
  const passage = capturePassage(editor)!;
  const decorations = refinementDecorations(
    editor,
    [editor.children[0]!.children[0]!, [0, 0]],
    { passage, text: 'bad grammar indeed' },
  );
  expect(
    decorations.some(
      (range) => range.revisionAfter === ' indeed' && range.focus.offset === 21,
    ),
  ).toBe(true);
  passage.range.unref();
});

test('inline diff follows edits before the passage and disappears if selected text changes', () => {
  const editor = selectedEditor();
  const passage = capturePassage(editor)!;
  const preview = { passage, text: 'good grammar' };
  editor.tf.insertText('New ', { at: { path: [0, 0], offset: 0 } });
  const entry = () =>
    [editor.children[0]!.children[0]!, [0, 0]] satisfies Parameters<
      typeof refinementDecorations
    >[1];
  expect(
    refinementDecorations(editor, entry(), preview).some(
      (range) => range.revisionRemoved && range.anchor.offset === 14,
    ),
  ).toBe(true);
  editor.tf.insertText('different', { at: passage.range.current! });
  expect(refinementDecorations(editor, entry(), preview)).toEqual([]);
  passage.range.unref();
});

test('inline diff spans formatted leaves and multiple paragraphs', () => {
  const editor = createDocumentEditor([
    { type: 'p', children: [{ text: 'Start ' }, { text: 'bad', bold: true }] },
    { type: 'p', children: [{ text: 'grammar end.' }] },
  ]);
  editor.tf.select({
    anchor: { path: [0, 1], offset: 0 },
    focus: { path: [1, 0], offset: 7 },
  });
  const passage = capturePassage(editor)!;
  const preview = {
    passage,
    text: passage.text.replace('bad', 'good').replace('grammar', 'wording'),
  };
  const first = refinementDecorations(
    editor,
    [editor.children[0]!.children[1]!, [0, 1]],
    preview,
  );
  const second = refinementDecorations(
    editor,
    [editor.children[1]!.children[0]!, [1, 0]],
    preview,
  );
  expect(first.some((range) => range.revisionRemoved)).toBe(true);
  expect(second.some((range) => range.revisionRemoved)).toBe(true);
  expect(
    [...first, ...second]
      .map((range) => range.revisionBefore ?? range.revisionAfter ?? '')
      .join(''),
  ).toBe('goodwording');
  passage.range.unref();
});
