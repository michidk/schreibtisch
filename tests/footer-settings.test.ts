import { test, expect } from 'bun:test';
import { createRuntime } from '../src/server/api';
import {
  defaultFooterItems,
  footerSettingsSchema,
} from '../src/modules/settings/schema';
import {
  currentWpm,
  typingHistogram,
} from '../src/modules/documents/typing-speed';

test('footer defaults, saving all-hidden preferences, validation and stale writes', async () => {
  const previous = process.env.UPSTREAM_TOKEN;
  process.env.UPSTREAM_TOKEN = 'footer-test';
  const runtime = createRuntime(':memory:');
  const call = (method: string, body?: unknown) =>
    runtime.api(
      new Request('https://writing.example/api/settings/footer', {
        method,
        headers: {
          'x-schreibtisch-gate': 'footer-test',
          origin: 'https://writing.example',
          'content-type': 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
  try {
    const initial = footerSettingsSchema.parse(
      await (await call('GET')).json(),
    );
    expect(initial.value).toEqual(defaultFooterItems);
    expect(initial.value.characters).toBe(false);
    expect(initial.value.wpm).toBe(true);
    const value = {
      wpm: false,
      words: false,
      sentences: false,
      paragraphs: false,
      links: false,
      characters: false,
    };
    const result = await call('PUT', { value, revision: initial.revision });
    expect(result.status).toBe(200);
    const saved = footerSettingsSchema.parse(await result.json());
    expect(saved).toEqual({ value, revision: initial.revision + 1 });
    expect(await (await call('GET')).json()).toEqual(saved);
    expect((await call('PUT', initial)).status).toBe(409);
    expect(
      (await call('PUT', { ...saved, value: { ...value, characters: 'yes' } }))
        .status,
    ).toBe(400);
    const enabled = await call('PUT', {
      ...saved,
      value: { ...value, characters: true },
    });
    expect(enabled.status).toBe(200);
    expect(
      footerSettingsSchema.parse(await enabled.json()).value.characters,
    ).toBe(true);
  } finally {
    await runtime.close();
    if (previous === undefined) delete process.env.UPSTREAM_TOKEN;
    else process.env.UPSTREAM_TOKEN = previous;
  }
});

test('current WPM drops immediately during a pause and reaches zero after fifteen seconds', () => {
  const samples = [{ time: 1000, characters: 25 }];
  expect(currentWpm(samples, 1000)).toBe(40);
  expect(currentWpm(samples, 6000)).toBe(27);
  expect(currentWpm(samples, 11000)).toBe(13);
  expect(currentWpm(samples, 16000)).toBe(0);
  expect(currentWpm([], 10_000)).toBe(0);
  expect(currentWpm([{ time: 20_000, characters: 50 }], 10_000)).toBe(0);
  const steady = Array.from({ length: 150 }, (_, i) => ({
    time: i * 100,
    characters: 1,
  }));
  expect(currentWpm(steady, 15000)).toBe(119);
});

test('typing histogram advances during idle time and excludes old and future input', () => {
  const samples = [
    { time: 1000, characters: 5 },
    { time: 4000, characters: 3 },
  ];
  expect(typingHistogram(samples, 1000).at(-1)).toBe(5);
  expect(typingHistogram(samples, 3000).at(-2)).toBe(5);
  expect(typingHistogram(samples, 62000).reduce((a, b) => a + b, 0)).toBe(3);
  expect(typingHistogram(samples, 64000).every((value) => value === 0)).toBe(
    true,
  );
});
