import * as Y from 'yjs';

export type UndoAction = 'undo' | 'redo';
type Entry = { id: string; label: string };

export function createUndoHistory(document: Y.Doc) {
  const trackedOrigins = new Set<unknown>();
  let saving = true;
  let entry: Entry | undefined;
  let previousOrigin: unknown;
  const pendingOrigins = new Map<unknown, number>();
  const manager = new Y.UndoManager(document.get('content', Y.XmlText), {
    trackedOrigins,
    captureTransaction: () => saving,
  });
  const prepare = (transaction: Y.Transaction) => {
    if (transaction.origin !== previousOrigin) manager.stopCapturing();
    previousOrigin = transaction.origin;
    pendingOrigins.set(
      transaction.origin,
      (pendingOrigins.get(transaction.origin) ?? 0) + 1,
    );
    trackedOrigins.add(transaction.origin);
  };
  const finished = (transaction: Y.Transaction) => {
    const remaining = (pendingOrigins.get(transaction.origin) ?? 1) - 1;
    if (remaining > 0) pendingOrigins.set(transaction.origin, remaining);
    else {
      pendingOrigins.delete(transaction.origin);
      if (transaction.origin !== manager)
        trackedOrigins.delete(transaction.origin);
    }
  };
  document.on('beforeTransaction', prepare);
  document.on('afterTransaction', finished);
  manager.on('stack-item-added', ({ stackItem }) => {
    stackItem.meta.set(
      'entry',
      entry ?? {
        id: crypto.randomUUID(),
        label: 'Writing',
      },
    );
  });
  const entries = (stack: typeof manager.undoStack) =>
    stack
      .slice(-20)
      .reverse()
      .map((item) => item.meta.get('entry') as Entry);
  return {
    read: () => ({
      undo: entries(manager.undoStack),
      redo: entries(manager.redoStack),
    }),
    withoutSaving<T>(action: () => T) {
      const previous = saving;
      saving = false;
      try {
        return action();
      } finally {
        saving = previous;
      }
    },
    capture<T>(label: string, action: () => T) {
      manager.stopCapturing();
      entry = { id: crypto.randomUUID(), label };
      try {
        return action();
      } finally {
        entry = undefined;
        manager.stopCapturing();
      }
    },
    apply(action: UndoAction) {
      const stack = action === 'undo' ? manager.undoStack : manager.redoStack;
      if (!stack.length) return false;
      entry = stack.at(-1)!.meta.get('entry') as Entry;
      manager.stopCapturing();
      try {
        return manager[action]() !== null;
      } finally {
        entry = undefined;
        manager.stopCapturing();
      }
    },
    destroy() {
      document.off('beforeTransaction', prepare);
      document.off('afterTransaction', finished);
      manager.destroy();
    },
  };
}
