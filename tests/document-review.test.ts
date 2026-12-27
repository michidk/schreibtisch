import { reviewActionDecoration } from '../src/modules/documents/refinement-diff';
import { expect, test } from 'bun:test';
import { createDocumentEditor } from '../src/modules/documents/schema';
import {
  captureReview,
  attachReview,
  locateChanges,
} from '../src/modules/documents/document-review';
import { applyRefinement } from '../src/modules/documents/refinement';

test('document suggestions accept independently, preserve marks and leave declined edits unchanged', () => {
  const editor = createDocumentEditor([
    {
      type: 'p',
      children: [{ text: 'This are wrong. Also teh word.', bold: true }],
    },
    { type: 'img', url: '/api/assets/test', children: [{ text: '' }] },
  ]);
  const captured = captureReview(editor);
  const suggestions = attachReview(editor, captured, {
    suggestions: [
      {
        segmentId: 0,
        original: 'This are',
        replacement: 'This is',
        reason: 'Agreement',
      },
      { segmentId: 0, original: 'teh', replacement: 'the', reason: 'Spelling' },
    ],
  });
  captured.forEach((segment) => segment.range.unref());
  expect(suggestions).toHaveLength(2);
  expect(editor.api.string([0])).toBe('This are wrong. Also teh word.');
  const first = suggestions[0]!;
  applyRefinement(editor, first.passage, first.text);
  const second = suggestions[1]!;
  expect(editor.api.string(second.passage.range.current!)).toBe('teh');
  second.passage.range.unref();
  expect(editor.api.string([0])).toBe('This is wrong. Also teh word.');
  expect(editor.children[0]?.children[0]?.bold).toBe(true);
  expect(editor.children[1]?.type).toBe('img');
});

test('review ignores ambiguous, overlapping, invented, and stale suggestions', () => {
  const editor = createDocumentEditor([
    { type: 'p', children: [{ text: 'Same Same. Bad text.' }] },
  ]);
  const captured = captureReview(editor);
  const suggestions = attachReview(editor, captured, {
    suggestions: [
      {
        segmentId: 0,
        original: 'Same',
        replacement: 'Other',
        reason: 'Ambiguous',
      },
      {
        segmentId: 0,
        original: 'Bad text',
        replacement: 'Good text',
        reason: 'Valid',
      },
      {
        segmentId: 0,
        original: 'text',
        replacement: 'words',
        reason: 'Overlapping',
      },
      {
        segmentId: 0,
        original: 'Invented',
        replacement: 'Other',
        reason: 'Missing',
      },
    ],
  });
  expect(suggestions).toHaveLength(1);
  editor.tf.insertText('New ', { at: { path: [0, 0], offset: 15 } });
  expect(() =>
    applyRefinement(editor, suggestions[0]!.passage, suggestions[0]!.text),
  ).toThrow('changed');
  suggestions.forEach((item) => item.passage.range.unref());
  expect(
    attachReview(editor, captured, {
      suggestions: [
        { segmentId: 0, original: 'Bad', replacement: 'Good', reason: 'Stale' },
      ],
    }),
  ).toEqual([]);
  captured.forEach((segment) => segment.range.unref());
});

test('review leaves code out of correction targets', () => {
  const editor = createDocumentEditor([
    {
      type: 'p',
      children: [{ text: 'Review me' }, { text: 'variable_nmae', code: true }],
    },
    {
      type: 'code_block',
      children: [{ type: 'code_line', children: [{ text: 'const teh = 1' }] }],
    },
  ]);
  const captured = captureReview(editor);
  expect(captured.map((item) => item.text)).toEqual(['Review me']);
  captured.forEach((segment) => segment.range.unref());
});

test('review controls appear once at the passage end and disappear for stale text', () => {
  const editor = createDocumentEditor([
    {
      type: 'p',
      children: [{ text: 'Bad ', bold: true }, { text: 'sentence.' }],
    },
  ]);
  const captured = captureReview(editor);
  const suggestions = attachReview(editor, captured, {
    suggestions: [
      {
        segmentId: 1,
        original: 'sentence.',
        replacement: 'Better sentence.',
        reason: 'Clarity',
      },
    ],
  });
  const suggestion = suggestions[0]!;
  const first = editor.api.node([0, 0])!;
  const last = editor.api.node([0, 1])!;
  expect(reviewActionDecoration(editor, first, suggestion)).toEqual([]);
  expect(reviewActionDecoration(editor, last, suggestion)).toEqual([
    {
      anchor: { path: [0, 1], offset: 8 },
      focus: { path: [0, 1], offset: 9 },
      reviewActionId: suggestion.id,
    },
  ]);
  editor.tf.insertText('Changed', { at: { path: [0, 1], offset: 2 } });
  expect(
    reviewActionDecoration(editor, editor.api.node([0, 1])!, suggestion),
  ).toEqual([]);
  suggestions.forEach((item) => item.passage.range.unref());
  captured.forEach((item) => item.range.unref());
});

test('proposed changes attach only where the original wording occurs once', () => {
  const editor = createDocumentEditor([
    { type: 'p', children: [{ text: 'Same Same. Bad text.' }] },
    { type: 'p', children: [{ text: 'Another Bad paragraph.' }] },
  ]);
  const captured = captureReview(editor);
  const located = locateChanges(captured, [
    { original: 'Same', replacement: 'Other', reason: 'Repeated in one run' },
    { original: 'Bad', replacement: 'Good', reason: 'In two paragraphs' },
    { original: 'Missing', replacement: 'Found', reason: 'Invented' },
    { original: 'Bad text', replacement: 'Good text', reason: 'Valid' },
  ]);
  expect(located).toEqual([
    {
      segmentId: 0,
      original: 'Bad text',
      replacement: 'Good text',
      reason: 'Valid',
    },
  ]);
  const [suggestion] = attachReview(editor, captured, { suggestions: located });
  captured.forEach((segment) => segment.range.unref());
  applyRefinement(editor, suggestion!.passage, suggestion!.text);
  expect(editor.api.string([0])).toBe('Same Same. Good text.');
});
