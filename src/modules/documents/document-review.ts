import { z } from 'zod';
import { TextApi, type SlateEditor } from 'platejs';
import type { RefinementPreview } from './refinement-diff';

export const reviewPresets = [
  {
    id: 'corrections',
    label: 'Correct mistakes',
    instruction:
      'Correct spelling, grammar, and punctuation only. Preserve wording and tone wherever possible.',
  },
  {
    id: 'clarity',
    label: 'Improve clarity',
    instruction:
      'Suggest targeted changes to unclear, repetitive, or awkward wording. Preserve the author’s meaning, facts, and voice.',
  },
  {
    id: 'style',
    label: 'Polish style',
    instruction:
      'Suggest targeted improvements to rhythm, word choice, and flow in accordance with the writing style. Preserve personality, meaning, and facts. Avoid generic AI phrasing.',
  },
] as const;
export const reviewModeSchema = z.enum(['corrections', 'clarity', 'style']);
export const reviewInputSchema = z
  .object({
    mode: reviewModeSchema,
    segments: z
      .array(
        z.object({
          id: z.number().int().nonnegative(),
          text: z.string().min(1).max(20000),
        }),
      )
      .min(1)
      .max(2000),
  })
  .refine(
    (value) =>
      value.segments.reduce((sum, segment) => sum + segment.text.length, 0) <=
      120000,
    'Review documents of up to 120,000 characters at a time.',
  );
export const reviewResultSchema = z.object({
  suggestions: z
    .array(
      z.object({
        segmentId: z.number().int().nonnegative(),
        original: z.string().min(1).max(4000),
        replacement: z.string().max(4000),
        reason: z.string().min(1).max(500),
      }),
    )
    .max(40),
});
export const proposedChangesSchema = z.object({
  scope: z
    .enum(['local', 'document'])
    .describe(
      'local: changes to one passage or a few sentences, reviewed in a dialog. document: a review across the whole document, shown inline in the text.',
    ),
  changes: z
    .array(
      z.object({
        original: z.string().min(1).max(4000),
        replacement: z.string().max(4000),
        reason: z.string().min(1).max(500),
      }),
    )
    .min(1)
    .max(40),
});
export type Proposal = z.infer<typeof proposedChangesSchema>;
export type ProposedChange = z.infer<
  typeof proposedChangesSchema
>['changes'][number];

/**
 * Assign each change to the only text run that contains its original wording once.
 * shortcut: a change cannot span formatting boundaries, upgrade when proposals need to cross bold/link runs.
 */
export function locateChanges(
  segments: { id: number; text: string }[],
  changes: ProposedChange[],
) {
  return changes.flatMap((change) => {
    const matches = segments.filter((segment) =>
      segment.text.includes(change.original),
    );
    const text = matches[0]?.text;
    return matches.length === 1 &&
      text &&
      text.indexOf(change.original) === text.lastIndexOf(change.original) &&
      change.original !== change.replacement
      ? [{ ...change, segmentId: matches[0]!.id }]
      : [];
  });
}

export type ReviewSuggestion = z.infer<
  typeof reviewResultSchema
>['suggestions'][number] &
  RefinementPreview & { id: string };

export function captureReview(editor: SlateEditor) {
  const segments: {
    id: number;
    text: string;
    range: ReturnType<SlateEditor['api']['rangeRef']>;
  }[] = [];
  for (const [node, path] of editor.api.nodes({
    at: [],
    match: TextApi.isText,
  })) {
    if (!TextApi.isText(node) || !node.text.trim() || node.code) continue;
    if (
      editor.api.above({
        at: path,
        match: (ancestor) =>
          ancestor.type === 'img' ||
          ancestor.type === 'code_block' ||
          ancestor.type === 'code_line',
      })
    )
      continue;
    segments.push({
      id: segments.length,
      text: node.text,
      range: editor.api.rangeRef(
        {
          anchor: { path, offset: 0 },
          focus: { path, offset: node.text.length },
        },
        { affinity: 'inward' },
      ),
    });
  }
  return segments;
}

export function attachReview(
  editor: SlateEditor,
  segments: ReturnType<typeof captureReview>,
  result: z.infer<typeof reviewResultSchema>,
) {
  const suggestions: ReviewSuggestion[] = [];
  for (const suggestion of result.suggestions) {
    const segment = segments.find((item) => item.id === suggestion.segmentId);
    const range = segment?.range.current;
    if (
      !segment ||
      !range ||
      editor.api.string(range) !== segment.text ||
      suggestion.original === suggestion.replacement
    )
      continue;
    const offset = segment.text.indexOf(suggestion.original);
    if (
      offset < 0 ||
      segment.text.indexOf(suggestion.original, offset + 1) !== -1
    )
      continue;
    const start = range.anchor;
    const proposed = {
      anchor: { path: start.path, offset: start.offset + offset },
      focus: {
        path: start.path,
        offset: start.offset + offset + suggestion.original.length,
      },
    };
    if (
      suggestions.some((item) => {
        const existing = item.passage.range.current;
        return (
          existing &&
          existing.anchor.path.join('.') === proposed.anchor.path.join('.') &&
          existing.anchor.offset < proposed.focus.offset &&
          proposed.anchor.offset < existing.focus.offset
        );
      })
    )
      continue;
    suggestions.push({
      ...suggestion,
      id: crypto.randomUUID(),
      text: suggestion.replacement,
      passage: {
        text: suggestion.original,
        range: editor.api.rangeRef(proposed, { affinity: 'inward' }),
      },
    });
  }
  return suggestions;
}
