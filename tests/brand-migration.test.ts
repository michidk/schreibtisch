import { test, expect } from 'bun:test';
import {
  migrateBrowserStorage,
  legacyChatKinds,
} from '../src/lib/legacy-brand';
import {
  decodeChatMessage,
  encodeChatMessage,
} from '../src/modules/documents/chat-passage';

test('renaming preserves browser buffers, preferences and existing new values idempotently', () => {
  const prefix = legacyChatKinds[0].split('.')[0];
  const data = new Map<string, string>([
    [`${prefix}.theme`, 'dark'],
    [`${prefix}.note-buffer:doc:note`, 'unsaved note'],
    [`${prefix}.document`, 'old'],
    ['schreibtisch.document', 'new'],
    ['unrelated', 'keep'],
  ]);
  const storage: Storage = {
    get length() {
      return data.size;
    },
    key: (index) => [...data.keys()][index] ?? null,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
    clear: () => {
      data.clear();
    },
  };
  migrateBrowserStorage(storage);
  migrateBrowserStorage(storage);
  expect(storage.getItem('schreibtisch.theme')).toBe('dark');
  expect(storage.getItem('schreibtisch.note-buffer:doc:note')).toBe(
    'unsaved note',
  );
  expect(storage.getItem('schreibtisch.document')).toBe('new');
  expect(storage.getItem('unrelated')).toBe('keep');
  expect(storage.getItem(`${prefix}.note-buffer:doc:note`)).toBe(
    'unsaved note',
  );
});

test('old chat envelopes remain readable while new envelopes use the new brand', () => {
  for (const kind of legacyChatKinds)
    expect(
      decodeChatMessage(
        JSON.stringify({ kind, message: 'Keep my writing', passages: [] }),
      ).message,
    ).toBe('Keep my writing');
  const passage = {
    id: crypto.randomUUID(),
    documentId: 'document',
    generation: 1,
    text: 'Writing',
    anchor: [1],
    focus: [2],
  };
  const message = encodeChatMessage('Change this', [passage]);
  expect(JSON.parse(message).kind).toBe('schreibtisch.chat-message');
  expect(decodeChatMessage(message).passages).toEqual([passage]);
});
