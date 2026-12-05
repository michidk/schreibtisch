import type { SlateEditor } from 'platejs';
import { upsertLink, unwrapLink } from '@platejs/link';

export function linkUrl(value: string) {
  const url = value.trim();
  if (/^(\/(?!\/)|#)/.test(url)) return url;
  const normalized = /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/:?#]|$)/i.test(url)
    ? `https://${url}`
    : url;
  try {
    const parsed = new URL(normalized);
    if (['https:', 'http:', 'mailto:'].includes(parsed.protocol))
      return normalized;
  } catch {}
  throw new Error('Enter a web address, email link, or relative URL.');
}
export function captureLink(editor: SlateEditor) {
  if (!editor.selection) return null;
  const existing = editor.api.above({ match: { type: 'a' } });
  const range =
    !editor.api.isExpanded() && existing
      ? editor.api.range(existing[1])
      : editor.selection;
  if (!range) return null;
  const text = editor.api.string(range);
  if (!text.trim()) return null;
  return {
    range: editor.api.rangeRef(range, { affinity: 'inward' }),
    text,
    url: existing ? String(existing[0].url ?? '') : '',
  };
}
export function applyLink(
  editor: SlateEditor,
  passage: NonNullable<ReturnType<typeof captureLink>>,
  value: string | null,
) {
  const url = value === null ? null : linkUrl(value);
  const range = passage.range.current;
  if (!range || editor.api.string(range) !== passage.text)
    throw new Error(
      'The selected text changed. Select it again before editing the link.',
    );
  editor.tf.select(range);
  if (url === null) unwrapLink(editor, { split: true });
  else if (!upsertLink(editor, { url, skipValidation: true }))
    throw new Error('A link cannot be inserted in this selection.');
}
