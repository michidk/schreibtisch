import { legacyChatKinds } from '../../lib/legacy-brand';
import { z } from 'zod';
import { RangeApi, type SlateEditor } from 'platejs';
import {
  YjsEditor,
  slatePointToRelativePosition,
  relativePositionToSlatePoint,
} from '@slate-yjs/core';
import * as Y from 'yjs';
import { captureChatResources, chatResourcesSchema } from './chat-resources';

const positionSchema = z
  .array(z.number().int().min(0).max(255))
  .min(1)
  .max(1024);
export const chatPassageSchema = z.object({
  id: z.string().uuid(),
  documentId: z.string(),
  generation: z.number().int().positive(),
  text: z.string().min(1).max(10000),
  resources: chatResourcesSchema.optional(),
  anchor: positionSchema,
  focus: positionSchema,
});
export type ChatPassage = z.infer<typeof chatPassageSchema>;
const pointSchema = z.object({
  path: z.array(z.number().int().nonnegative()).min(1).max(100),
  offset: z.number().int().nonnegative(),
});
export const chatEditorContextSchema = z.object({
  documentId: z.string(),
  generation: z.number().int().positive(),
  anchor: pointSchema,
  focus: pointSchema,
  focusBlockId: z.string().optional(),
  before: z.string().max(1600),
  selectedText: z.string().max(10000),
  selectionTruncated: z.boolean(),
  after: z.string().max(1600),
  resources: chatResourcesSchema
    .extend({
      scope: z.enum(['selection', 'focusBlock']),
    })
    .optional(),
  passage: chatPassageSchema.optional(),
});
export type ChatEditorContext = z.infer<typeof chatEditorContextSchema>;
const envelopeSchema = z.object({
  kind: z.enum(['schreibtisch.chat-message', ...legacyChatKinds]),
  message: z.string(),
  passages: z.array(chatPassageSchema).max(5),
  editorContext: chatEditorContextSchema.optional(),
});
export function encodeChatMessage(
  message: string,
  passages: ChatPassage[],
  editorContext?: ChatEditorContext,
) {
  return passages.length || editorContext
    ? JSON.stringify({
        kind: 'schreibtisch.chat-message',
        message,
        passages,
        editorContext,
      })
    : message;
}
export function decodeChatMessage(content: string): {
  message: string;
  passages: ChatPassage[];
  editorContext?: ChatEditorContext;
} {
  try {
    const parsed = envelopeSchema.safeParse(JSON.parse(content));
    if (parsed.success) return parsed.data;
  } catch {}
  return { message: content, passages: [] };
}
export function captureChatPassage(
  editor: SlateEditor,
  documentId: string,
  generation: number,
  range: NonNullable<SlateEditor['selection']>,
) {
  if (!YjsEditor.isYjsEditor(editor))
    throw new Error('Wait for the document to connect.');
  const text = editor.api.string(range);
  if (!text.trim() || text.length > 10000)
    throw new Error('Select a passage of up to 10,000 characters.');
  editor.flushLocalChanges();
  const [start, end] = RangeApi.edges(range);
  const anchor = slatePointToRelativePosition(editor.sharedRoot, editor, start);
  // Inward affinity keeps typing at the boundaries outside the reference.
  const focus = slatePointToRelativePosition(editor.sharedRoot, editor, end);
  const absolute = Y.createAbsolutePositionFromRelativePosition(
    focus,
    editor.sharedRoot.doc!,
  );
  if (!absolute) throw new Error('Could not anchor the selected passage.');
  const endPosition = Y.createRelativePositionFromTypeIndex(
    absolute.type,
    absolute.index,
    -1,
  );
  return chatPassageSchema.parse({
    id: crypto.randomUUID(),
    documentId,
    generation,
    text,
    resources: captureChatResources(editor.api.fragment(range)),
    anchor: Array.from(Y.encodeRelativePosition(anchor)),
    focus: Array.from(Y.encodeRelativePosition(endPosition)),
  });
}
export function resolveChatPassage(editor: SlateEditor, passage: ChatPassage) {
  if (!YjsEditor.isYjsEditor(editor))
    throw new Error('Document binding unavailable');
  const anchor = relativePositionToSlatePoint(
    editor.sharedRoot,
    editor,
    Y.decodeRelativePosition(Uint8Array.from(passage.anchor)),
  );
  const focus = relativePositionToSlatePoint(
    editor.sharedRoot,
    editor,
    Y.decodeRelativePosition(Uint8Array.from(passage.focus)),
  );
  if (!anchor || !focus)
    throw new Error('The referenced passage no longer exists.');
  const range = { anchor, focus };
  if (editor.api.string(range) !== passage.text)
    throw new Error(
      'The referenced passage changed. Add it to chat again before editing it.',
    );
  return range;
}
