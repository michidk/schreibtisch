import { YjsPlugin } from '@platejs/yjs/react';
import { HocuspocusProviderWrapper } from '@platejs/yjs';
import { observeSyncConnection } from '../modules/documents/sync-connection';
import { SaveTracker } from '../modules/documents/save-tracker';
import { YHistoryEditor, YjsEditor } from '@slate-yjs/core';
import type { UndoAction } from '../modules/documents/undo-history';
import type { SlateEditor } from 'platejs';
import type * as Y from 'yjs';
import { z } from 'zod';
export function sessionPlugin(
  doc: Y.Doc,
  origin: symbol,
  documentId: string,
  generation: number,
) {
  return YjsPlugin.configure({
    options: {
      ydoc: doc,
      cursors: undefined,
      localOrigin: origin,
      providers: [
        {
          type: 'indexeddb',
          options: { docName: `document:${documentId}:g${generation}` },
        },
        {
          type: 'hocuspocus',
          options: {
            name: `document:${documentId}:g${generation}`,
            url: `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/collaboration`,
          },
        },
      ],
    },
  });
}
export type SessionOptions = {
  editor: SlateEditor;
  doc: Y.Doc;
  origin: symbol;
  documentId: string;
  generation: number;
  callbacks: {
    onStatus: (status: string) => void;
    onConnectionChange: (connected: boolean) => void;
    onError: (message: string) => void;
  };
};
export function openSession({
  editor,
  doc,
  origin,
  documentId,
  generation,
  callbacks,
}: SessionOptions) {
  const tracker = new SaveTracker();
  let disposed = false;
  let timer: ReturnType<typeof setTimeout>;
  let provider: HocuspocusProviderWrapper['provider'] | undefined;
  let stopObserving: (() => void) | undefined;
  let historyQueue = Promise.resolve();
  const historyRequests = new Map<
    string,
    { resolve: () => void; reject: (error: Error) => void }
  >();
  const history = (action: UndoAction) => {
    const request = historyQueue.then(async () => {
      if (YjsEditor.isYjsEditor(editor)) YjsEditor.flushLocalChanges(editor);
      await flush();
      if (!provider?.isSynced || disposed)
        throw new Error('Reconnect before undoing or redoing changes.');
      const requestId = crypto.randomUUID();
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          historyRequests.delete(requestId);
          reject(
            new Error(
              'Undo/redo was not confirmed. Inspect the document before retrying.',
            ),
          );
        }, 10000);
        const finish = (error?: Error) => {
          clearTimeout(timer);
          historyRequests.delete(requestId);
          if (error) reject(error);
          else resolve();
        };
        historyRequests.set(requestId, {
          resolve: () => finish(),
          reject: (error) => finish(error),
        });
        try {
          provider!.sendStateless(JSON.stringify({ type: action, requestId }));
        } catch (error) {
          finish(
            error instanceof Error
              ? error
              : new Error('Undo/redo request could not be sent.'),
          );
        }
      });
    });
    historyQueue = request.catch(() => {});
    return request;
  };
  const waiting = new Map<
    string,
    {
      resolve: () => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  const flush = () =>
    new Promise<void>((resolve, reject) => {
      if (!provider || !provider.isSynced || disposed) {
        reject(
          new Error('Wait for the document to connect before continuing.'),
        );
        return;
      }
      const id = tracker.request();
      let poll: ReturnType<typeof setTimeout> | undefined;
      const cleanup = () => {
        clearTimeout(deadline);
        clearTimeout(poll);
        waiting.delete(id);
      };
      const fail = (error: Error) => {
        cleanup();
        reject(error);
      };
      const deadline = setTimeout(
        () => fail(new Error('The server has not confirmed this save.')),
        10000,
      );
      waiting.set(id, {
        resolve: () => {
          cleanup();
          resolve();
        },
        reject: fail,
        timer: deadline,
      });
      const check = () => {
        if (disposed || !provider?.isSynced)
          return fail(new Error('The document disconnected before saving.'));
        if (provider.hasUnsyncedChanges) {
          poll = setTimeout(check, 40);
          return;
        }
        provider.sendStateless(
          JSON.stringify({ type: 'flush', requestId: id }),
        );
      };
      check();
    });
  const saveSoon = () => {
    clearTimeout(timer);
    callbacks.onStatus('Saving');
    timer = setTimeout(() => {
      void flush().catch((error) => {
        if (disposed) return;
        callbacks.onStatus(provider?.isSynced ? 'Save failed' : 'Offline');
        if (provider?.isSynced) callbacks.onError(error.message);
      });
    }, 600);
  };
  const changed = (_update: Uint8Array, transactionOrigin: unknown) => {
    if (transactionOrigin === origin) {
      tracker.edit();
      saveSoon();
    }
  };
  doc.on('update', changed);
  const ready = editor
    .getApi(YjsPlugin)
    .yjs.init({ id: `document:${documentId}:g${generation}` })
    .then(() => {
      if (disposed) return;
      const wrapper = editor
        .getOptions(YjsPlugin)
        ._providers.find((p) => p instanceof HocuspocusProviderWrapper);
      if (!(wrapper instanceof HocuspocusProviderWrapper))
        throw new Error('Collaboration provider unavailable');
      provider = wrapper.provider;
      if (YHistoryEditor.isYHistoryEditor(editor)) {
        editor.undoManager.clear();
        editor.undoManager.trackedOrigins.clear();
        const requestHistory = (action: UndoAction) => {
          void history(action).catch((error: Error) => {
            if (!disposed) callbacks.onError(error.message);
          });
        };
        editor.undo = () => requestHistory('undo');
        editor.redo = () => requestHistory('redo');
      }
      provider.on('stateless', ({ payload }: { payload: string }) => {
        const parsed = z
          .discriminatedUnion('type', [
            z.object({ type: z.literal('saved'), requestId: z.string() }),
            z.object({
              type: z.literal('history-result'),
              requestId: z.string(),
              status: z.enum(['applied', 'empty', 'conflict']),
            }),
            z.object({ type: z.literal('save-error'), message: z.string() }),
          ])
          .safeParse(
            (() => {
              try {
                return JSON.parse(payload);
              } catch {
                return null;
              }
            })(),
          );
        if (!parsed.success) return;
        if (parsed.data.type === 'save-error') {
          callbacks.onStatus('Save failed');
          callbacks.onError(parsed.data.message);
          for (const w of waiting.values()) {
            clearTimeout(w.timer);
            w.reject(new Error(parsed.data.message));
          }
          waiting.clear();
          for (const request of historyRequests.values())
            request.reject(new Error(parsed.data.message));
          return;
        }
        if (parsed.data.type === 'history-result') {
          const request = historyRequests.get(parsed.data.requestId);
          if (parsed.data.status === 'conflict')
            request?.reject(
              new Error('The document changed. Inspect it before retrying.'),
            );
          else request?.resolve();
          return;
        }
        tracker.acknowledge(parsed.data.requestId);
        const w = waiting.get(parsed.data.requestId);
        if (w) {
          clearTimeout(w.timer);
          w.resolve();
          waiting.delete(parsed.data.requestId);
        }
        callbacks.onStatus(tracker.saved ? 'Saved' : 'Saving');
      });
      stopObserving = observeSyncConnection(provider, {
        ready: () => {
          callbacks.onConnectionChange(true);
          saveSoon();
        },
        connecting: () => callbacks.onStatus('Connecting'),
        disconnected: () => {
          callbacks.onConnectionChange(false);
          clearTimeout(timer);
          tracker.reconnect();
          for (const request of historyRequests.values())
            request.reject(
              new Error(
                'The document disconnected before undo/redo was confirmed.',
              ),
            );
          for (const wait of waiting.values())
            wait.reject(new Error('The document disconnected before saving.'));
          callbacks.onStatus('Offline');
        },
      });
    });
  return {
    ready,
    flush,
    history,
    dispose: () => {
      disposed = true;
      clearTimeout(timer);
      stopObserving?.();
      for (const request of historyRequests.values())
        request.reject(new Error('Editor closed'));
      for (const w of waiting.values()) {
        clearTimeout(w.timer);
        w.reject(new Error('Editor closed'));
      }
      doc.off('update', changed);
      editor.getApi(YjsPlugin).yjs.destroy();
      editor.getOptions(YjsPlugin).awareness?.destroy();
      doc.destroy();
    },
  };
}
