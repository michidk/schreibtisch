import { test, expect } from 'bun:test';
import {
  reconcileTextBuffer,
  textBufferSchema,
} from '../src/modules/documents/text-buffer';
test('dirty context preserves its original revision across remote changes and reloads', () => {
  const buffer = {
    text: 'My unsaved notes',
    base: 'Original notes',
    revision: 2,
  };
  const remote = reconcileTextBuffer(buffer, 'AI changed the notes', 3);
  expect(remote).toEqual(buffer);
  expect(
    textBufferSchema.parse(JSON.parse(JSON.stringify(remote))).revision,
  ).toBe(2);
  expect(
    reconcileTextBuffer(
      { text: 'Saved', base: 'Saved', revision: 2 },
      'New remote text',
      3,
    ),
  ).toEqual({ text: 'New remote text', base: 'New remote text', revision: 3 });
});
