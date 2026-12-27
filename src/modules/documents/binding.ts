import { createSlateEditor } from 'platejs';
import { BaseYjsPlugin } from '@platejs/yjs';
import { YHistoryEditor } from '@slate-yjs/core';
import type * as Y from 'yjs';
import { documentPlugins, withBlockIds } from './schema';

export function bindDocument(document: Y.Doc) {
  const localOrigin = Symbol('editor');
  const editor = createSlateEditor({
    plugins: [
      ...documentPlugins,
      BaseYjsPlugin.configure({
        options: {
          ydoc: document,
          cursors: undefined,
          localOrigin,
        },
      }),
    ],
    skipInitialization: true,
  });
  const call = (name: string) => {
    const fn = Reflect.get(editor, name);
    if (typeof fn !== 'function')
      throw new Error(`Missing Yjs binding: ${name}`);
    Reflect.apply(fn, editor, []);
  };
  const flush = () => {
    withBlockIds(editor.children).forEach((node, index) => {
      if (node.id !== editor.children[index]!.id)
        editor.tf.setNodes({ id: node.id }, { at: [index] });
    });
    call('flushLocalChanges');
  };
  call('connect');
  if (YHistoryEditor.isYHistoryEditor(editor))
    editor.undoManager.trackedOrigins.clear();
  flush();
  return {
    editor,
    origin: localOrigin,
    flush,
    disconnect: () => {
      call('disconnect');
      if (YHistoryEditor.isYHistoryEditor(editor)) editor.undoManager.destroy();
      editor.getOptions(BaseYjsPlugin).awareness?.destroy();
    },
  };
}
