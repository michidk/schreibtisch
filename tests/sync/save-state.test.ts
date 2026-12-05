import { test, expect } from 'bun:test';
import { SaveTracker } from '../../src/modules/documents/save-tracker';
test('an old acknowledgement cannot mark later typing as saved', () => {
  const t = new SaveTracker();
  t.edit();
  const request = t.request();
  t.edit();
  t.acknowledge(request);
  expect(t.saved).toBe(false);
  t.acknowledge(t.request());
  expect(t.saved).toBe(true);
});
test('an acknowledgement from an old connection is ignored', () => {
  const t = new SaveTracker();
  t.edit();
  const r = t.request();
  t.reconnect();
  t.acknowledge(r);
  expect(t.saved).toBe(false);
});
