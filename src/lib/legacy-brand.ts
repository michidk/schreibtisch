// Persisted browser data and chat envelopes predate the application rename.
export const legacyChatKinds = [
  'schreibstift.chat-message',
  'schreibwerk.chat-message',
] as const;
const legacyStoragePrefixes = ['schreibstift.', 'schreibwerk.'];

export function migrateBrowserStorage(storage: Storage) {
  const keys = Array.from({ length: storage.length }, (_, index) =>
    storage.key(index),
  );
  for (const key of keys) {
    if (!key) continue;
    const prefix = legacyStoragePrefixes.find((prefix) =>
      key.startsWith(prefix),
    );
    if (!prefix) continue;
    const target = `schreibtisch.${key.slice(prefix.length)}`;
    const value = storage.getItem(key);
    if (value !== null && storage.getItem(target) === null)
      storage.setItem(target, value);
  }
}
