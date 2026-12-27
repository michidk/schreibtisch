import type { SlateEditor } from 'platejs';
import { toggleList } from '@platejs/list';
import { toggleCodeBlock, unwrapCodeBlock } from '@platejs/code-block';
import { YHistoryEditor } from '@slate-yjs/core';
import { deserializeMd } from '@platejs/markdown';
import { insertTable } from '@platejs/table';

export const formattingCommands = [
  { id: 'bold', label: 'Toggle bold' },
  { id: 'italic', label: 'Toggle italic' },
  { id: 'underline', label: 'Toggle underline' },
  { id: 'strikethrough', label: 'Toggle strikethrough' },
  { id: 'code', label: 'Toggle inline code' },
  { id: 'p', label: 'Turn into normal text' },
  { id: 'h1', label: 'Turn into heading 1' },
  { id: 'h2', label: 'Turn into heading 2' },
  { id: 'h3', label: 'Turn into heading 3' },
  { id: 'bullets', label: 'Toggle bullet list' },
  { id: 'numbered', label: 'Toggle numbered list' },
  { id: 'quote', label: 'Toggle block quote' },
  { id: 'code-block', label: 'Toggle code block' },
  { id: 'undo', label: 'Undo' },
  { id: 'redo', label: 'Redo' },
] as const;
export type FormattingCommand = (typeof formattingCommands)[number]['id'];
export function historyShortcut(event: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  isComposing?: boolean;
}): 'undo' | 'redo' | undefined {
  if (event.isComposing || event.altKey || !(event.ctrlKey || event.metaKey))
    return;
  const key = event.key.toLowerCase();
  if (key === 'z') return event.shiftKey ? 'redo' : 'undo';
  if (key === 'y' && event.ctrlKey && !event.metaKey && !event.shiftKey)
    return 'redo';
}
export const selectionCommands = [
  { id: 'note', label: 'Add note to selection' },
  { id: 'alternatives', label: 'Alternative wording' },
  { id: 'prompt', label: 'Rewrite selected text…' },
  { id: 'chat', label: 'Add selection to chat' },
] as const;
export type SelectionCommand = (typeof selectionCommands)[number]['id'];
export type EditorCommand =
  FormattingCommand | SelectionCommand | 'link' | 'write' | 'table' | 'embed';
/** Inserts an empty table with a header row below the cursor and moves into it. */
export function insertDocumentTable(editor: SlateEditor) {
  insertTable(
    editor,
    { rowCount: 3, colCount: 3, header: true },
    { select: true },
  );
}
/** Inserts Markdown at the cursor; a single paragraph joins the current one. */
export function insertMarkdown(editor: SlateEditor, text: string) {
  editor.tf.insertFragment(deserializeMd(editor, text));
}
/**
 * Whether a "/" at the cursor is a command trigger rather than a literal slash.
 * Pass `typed` when the slash is already in the text before the cursor.
 */
export function slashOpensCommands(editor: SlateEditor, typed = false) {
  const block = editor.api.block();
  if (
    !editor.selection ||
    !block ||
    editor.api.some({ match: { type: 'code_block' } })
  )
    return false;
  if (editor.api.isExpanded()) return !typed;
  // Mid-word slashes ("and/or", URLs, dates) stay plain text.
  return (typed ? /(^|\s)\/$/ : /(^|\s)$/).test(
    editor.api.string({
      anchor: editor.api.start(block[1])!,
      focus: editor.selection.anchor,
    }),
  );
}
export function formatSelection(
  editor: SlateEditor,
  command: FormattingCommand,
) {
  switch (command) {
    case 'bold':
    case 'italic':
    case 'underline':
    case 'strikethrough':
    case 'code':
      editor.tf.toggleMark(command);
      return;
    case 'bullets':
      toggleList(editor, { listStyleType: 'disc' });
      return;
    case 'numbered':
      toggleList(editor, { listStyleType: 'decimal' });
      return;
    case 'code-block':
      toggleCodeBlock(editor);
      return;
    case 'undo':
      if (YHistoryEditor.isYHistoryEditor(editor)) editor.undo();
      return;
    case 'redo':
      if (YHistoryEditor.isYHistoryEditor(editor)) editor.redo();
      return;
    case 'p':
    case 'h1':
    case 'h2':
    case 'h3':
    case 'quote': {
      const type =
        command === 'quote'
          ? editor.api.block()?.[0].type === 'blockquote'
            ? 'p'
            : 'blockquote'
          : command;
      unwrapCodeBlock(editor);
      editor.tf.setNodes(
        { type },
        { match: (node) => editor.api.isBlock(node) },
      );
      return;
    }
  }
}
