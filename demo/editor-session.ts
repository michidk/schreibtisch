import { YjsPlugin } from '@platejs/yjs/react';
import { slateToDeterministicYjsState } from '@platejs/yjs';
import * as Y from 'yjs';
import type { SessionOptions } from '../src/platform/editor-session';
import { store } from './store';

export function sessionPlugin(doc: Y.Doc, origin: symbol) {
  return YjsPlugin.configure({
    options: { ydoc: doc, cursors: undefined, localOrigin: origin },
  });
}
export function openSession({
  editor,
  doc,
  documentId,
  callbacks,
}: SessionOptions) {
  const value = store.bodies.get(documentId);
  let disposed = false;
  let initialized = false;
  // Use the same Plate editor locally, without connecting a provider or persistence.
  const flush = async () => {
    if (!initialized) return;
    store.bodies.set(documentId, structuredClone(editor.children));
    const document = store.documents.get(documentId);
    if (document) document.updatedAt = Date.now();
  };
  const changed = () => {
    void flush();
  };
  const ready = (async () => {
    const update = await slateToDeterministicYjsState(
      documentId,
      value ?? [{ type: 'p', children: [{ text: '' }] }],
    );
    if (disposed) return;
    Y.applyUpdate(doc, update);
    const connect = Reflect.get(editor, 'connect');
    if (typeof connect !== 'function')
      throw new Error('Editor binding unavailable');
    Reflect.apply(connect, editor, []);
    editor.tf.init({ value: null });
    initialized = true;
    doc.on('update', changed);
    await flush();
    callbacks.onConnectionChange(true);
    callbacks.onStatus('Not saved');
  })();
  return {
    ready,
    flush,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      void flush();
      if (initialized) doc.off('update', changed);
      const disconnect = Reflect.get(editor, 'disconnect');
      if (initialized && typeof disconnect === 'function')
        Reflect.apply(disconnect, editor, []);
      editor.getOptions(YjsPlugin).awareness?.destroy();
      doc.destroy();
    },
  };
}
