import type { SlateEditor } from 'platejs';

export function capturePassage(editor: SlateEditor) {
  if (!editor.selection || !editor.api.isExpanded()) return null;
  const text = editor.api.string(editor.selection);
  if (!text.trim()) return null;
  return {
    text,
    range: editor.api.rangeRef(editor.selection, { affinity: 'inward' }),
  };
}
export function applyRefinement(
  editor: SlateEditor,
  passage: NonNullable<ReturnType<typeof capturePassage>>,
  text: string,
) {
  const range = passage.range.current;
  if (!range || editor.api.string(range) !== passage.text)
    throw new Error(
      'The selected passage changed. Select it again before replacing it.',
    );
  editor.tf.select(range);
  editor.tf.insertText(text);
  passage.range.unref();
}
