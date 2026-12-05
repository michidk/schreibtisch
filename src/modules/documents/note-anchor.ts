import { z } from 'zod';
import { chatPassageSchema } from './chat-passage';
import { relativePositionToSlatePoint, YjsEditor } from '@slate-yjs/core';
import { RangeApi, type SlateEditor, type Path } from 'platejs';
import * as Y from 'yjs';

const imageNoteAnchorSchema = chatPassageSchema
  .pick({ id: true, documentId: true, generation: true, text: true })
  .extend({ kind: z.literal('image'), imageId: z.string().min(1).max(200) });
export const noteAnchorSchema = z.union([
  imageNoteAnchorSchema,
  chatPassageSchema,
]);
export type NoteAnchor = z.infer<typeof noteAnchorSchema>;

export function isImageNoteAnchor(
  anchor: NoteAnchor,
): anchor is z.infer<typeof imageNoteAnchorSchema> {
  return 'kind' in anchor && anchor.kind === 'image';
}

export function captureImageNote(
  editor: SlateEditor,
  documentId: string,
  generation: number,
  path: Path,
) {
  const node = editor.api.node(path)?.[0];
  if (!node || node.type !== 'img')
    throw new Error('This image no longer exists.');
  const imageId =
    typeof node.id === 'string' && node.id ? node.id : crypto.randomUUID();
  if (node.id !== imageId) editor.tf.setNodes({ id: imageId }, { at: path });
  return imageNoteAnchorSchema.parse({
    kind: 'image',
    id: crypto.randomUUID(),
    documentId,
    generation,
    imageId,
    text:
      typeof node.alt === 'string' && node.alt.trim()
        ? node.alt.slice(0, 10000)
        : 'Image',
  });
}

export function resolveNoteImage(
  editor: SlateEditor,
  anchor: NoteAnchor,
  documentId: string,
  generation: number,
) {
  if (
    !isImageNoteAnchor(anchor) ||
    anchor.documentId !== documentId ||
    anchor.generation !== generation
  )
    return undefined;
  return editor.api
    .nodes({
      at: [],
      match: (node) => node.type === 'img' && node.id === anchor.imageId,
    })
    .next().value;
}

/** Notes follow edits within their range; a removed range stays detached. */
export function resolveNoteAnchor(
  editor: SlateEditor,
  anchor: NoteAnchor,
  documentId: string,
  generation: number,
) {
  if (isImageNoteAnchor(anchor)) {
    const image = resolveNoteImage(editor, anchor, documentId, generation);
    return image ? (editor.api.range(image[1]) ?? null) : null;
  }
  if (
    anchor.documentId !== documentId ||
    anchor.generation !== generation ||
    !YjsEditor.isYjsEditor(editor)
  )
    return null;
  try {
    const start = relativePositionToSlatePoint(
      editor.sharedRoot,
      editor,
      Y.decodeRelativePosition(Uint8Array.from(anchor.anchor)),
    );
    const end = relativePositionToSlatePoint(
      editor.sharedRoot,
      editor,
      Y.decodeRelativePosition(Uint8Array.from(anchor.focus)),
    );
    if (!start || !end) return null;
    const range = { anchor: start, focus: end };
    return RangeApi.isCollapsed(range) || !editor.api.string(range).trim()
      ? null
      : range;
  } catch {
    return null;
  }
}
