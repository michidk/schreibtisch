import { test, expect } from 'bun:test';
import { createRuntime } from '../src/server/api';
import { shortcutSettingsSchema } from '../src/modules/settings/schema';
import {
  effectiveShortcuts,
  shortcutActions,
} from '../src/modules/settings/shortcuts';

test('shortcut catalog has unique ids and only the essential defaults', () => {
  const ids = shortcutActions.map((action) => action.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(effectiveShortcuts({})).toEqual({
    'command-palette': 'Mod+K',
    bold: 'Mod+B',
    italic: 'Mod+I',
    underline: 'Mod+U',
  });
  expect(
    effectiveShortcuts({ bold: null, left: 'Mod+Shift+B', unknown: 'X' }),
  ).toEqual({
    'command-palette': 'Mod+K',
    italic: 'Mod+I',
    underline: 'Mod+U',
    left: 'Mod+Shift+B',
  });
});

test('shortcut settings save overrides, reject stale and invalid writes', async () => {
  const previous = process.env.UPSTREAM_TOKEN;
  process.env.UPSTREAM_TOKEN = 'shortcut-test';
  const runtime = createRuntime(':memory:');
  const call = (method: string, body?: unknown) =>
    runtime.api(
      new Request('https://writing.example/api/settings/shortcuts', {
        method,
        headers: {
          'x-schreibtisch-gate': 'shortcut-test',
          origin: 'https://writing.example',
          'content-type': 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
  try {
    const initial = shortcutSettingsSchema.parse(
      await (await call('GET')).json(),
    );
    expect(initial.value).toEqual({});
    const value = { 'command-palette': 'Mod+P', bold: null };
    const saved = shortcutSettingsSchema.parse(
      await (await call('PUT', { value, revision: initial.revision })).json(),
    );
    expect(saved).toEqual({ value, revision: initial.revision + 1 });
    expect(await (await call('GET')).json()).toEqual(saved);
    expect((await call('PUT', initial)).status).toBe(409);
    expect((await call('PUT', { ...saved, value: { bold: 42 } })).status).toBe(
      400,
    );
  } finally {
    await runtime.close();
    if (previous === undefined) delete process.env.UPSTREAM_TOKEN;
    else process.env.UPSTREAM_TOKEN = previous;
  }
});
