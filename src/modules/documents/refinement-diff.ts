import { diffWordsWithSpace } from 'diff';
import {
  PointApi,
  RangeApi,
  TextApi,
  type NodeEntry,
  type SlateEditor,
  type TRange,
} from 'platejs';
import type { capturePassage } from './refinement';

export type RefinementPreview = {
  passage: NonNullable<ReturnType<typeof capturePassage>>;
  text: string;
};

/** Decorations keep proposed revisions out of the saved document. */
export function refinementDecorations(
  editor: SlateEditor,
  entry: NodeEntry,
  preview: RefinementPreview | null,
): (TRange & {
  revisionRemoved?: boolean;
  revisionBefore?: string;
  revisionAfter?: string;
})[] {
  if (!preview || !TextApi.isText(entry[0])) return [];
  const range = preview.passage.range.current;
  if (!range || editor.api.string(range) !== preview.passage.text) return [];
  const [node, path] = entry;
  const intersection = RangeApi.intersection(range, {
    anchor: { path, offset: 0 },
    focus: { path, offset: TextApi.isText(node) ? node.text.length : 0 },
  });
  if (!intersection) return [];
  const [start, end] = RangeApi.edges(intersection);
  const [selectionStart, selectionEnd] = RangeApi.edges(range);
  const base = editor.api.string({
    anchor: selectionStart,
    focus: start,
  }).length;
  const limit = base + end.offset - start.offset;
  const decorations: ReturnType<typeof refinementDecorations> = [];
  let offset = 0;
  for (const change of diffWordsWithSpace(preview.passage.text, preview.text)) {
    if (change.added) {
      // Attach insertions to one real character, avoiding duplicate boundary renders.
      const atEnd = offset === preview.passage.text.length;
      if (
        (offset >= base && offset < limit) ||
        (atEnd && PointApi.equals(end, selectionEnd))
      ) {
        const local = start.offset + offset - base;
        decorations.push({
          anchor: {
            path,
            offset: atEnd ? Math.max(start.offset, local - 1) : local,
          },
          focus: {
            path,
            offset: atEnd ? local : Math.min(end.offset, local + 1),
          },
          ...(atEnd
            ? { revisionAfter: change.value }
            : { revisionBefore: change.value }),
        });
      }
    } else {
      const next = offset + change.value.length;
      if (change.removed && offset < limit && next > base) {
        decorations.push({
          anchor: {
            path,
            offset: start.offset + Math.max(offset, base) - base,
          },
          focus: { path, offset: start.offset + Math.min(next, limit) - base },
          revisionRemoved: true,
        });
      }
      offset = next;
    }
  }
  return decorations;
}

/** Place one set of controls at the end of each reviewed passage. */
export function reviewActionDecoration(
  editor: SlateEditor,
  entry: NodeEntry,
  suggestion: RefinementPreview & { id: string },
) {
  const range = suggestion.passage.range.current;
  if (
    !range ||
    !TextApi.isText(entry[0]) ||
    editor.api.string(range) !== suggestion.passage.text
  )
    return [];
  const [, end] = RangeApi.edges(range);
  const [node, path] = entry;
  if (!PointApi.equals({ path, offset: end.offset }, end) || end.offset === 0)
    return [];
  return [
    {
      anchor: { path, offset: Math.max(0, end.offset - 1) },
      focus: { path, offset: Math.min(node.text.length, end.offset) },
      reviewActionId: suggestion.id,
    },
  ];
}
