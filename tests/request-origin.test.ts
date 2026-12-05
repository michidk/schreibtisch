import { expect, test } from 'bun:test';
import { requestOrigin } from '../src/server/request-origin';
import { createRuntime } from '../src/server/api';

test('managed gateway origins allow same-origin saves and reject foreign origins', async () => {
  const previous = {
    auth: process.env.AUTH_MODE,
    preview: process.env.VIBEPOD_PREVIEW,
  };
  process.env.AUTH_MODE = 'managed-preview';
  process.env.VIBEPOD_PREVIEW = '1';
  const runtime = createRuntime(':memory:');
  const request = (origin: string) =>
    new Request('http://127.0.0.1:46347/api/documents', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-host': 'schreibtisch.preview.vibe.lohr.dev',
        'x-forwarded-proto': 'https',
        origin,
      },
      body: JSON.stringify({ title: 'Through the gateway' }),
    });
  try {
    const sameOrigin = request('https://schreibtisch.preview.vibe.lohr.dev');
    expect(requestOrigin(sameOrigin)).toBe(
      'https://schreibtisch.preview.vibe.lohr.dev',
    );
    expect((await runtime.api(sameOrigin)).status).toBe(201);
    expect((await runtime.api(request('https://other.example'))).status).toBe(
      403,
    );
    process.env.AUTH_MODE = 'header';
    expect(requestOrigin(request('https://other.example'))).toBe(
      'http://127.0.0.1:46347',
    );
  } finally {
    await runtime.close();
    if (previous.auth === undefined) delete process.env.AUTH_MODE;
    else process.env.AUTH_MODE = previous.auth;
    if (previous.preview === undefined) delete process.env.VIBEPOD_PREVIEW;
    else process.env.VIBEPOD_PREVIEW = previous.preview;
  }
});

test('managed preview uses its configured public protocol when an upgrade arrives over internal HTTP', () => {
  const keys = [
    'AUTH_MODE',
    'VIBEPOD_PREVIEW',
    'VIBEPOD_PREVIEW_URL',
    'VIBEPOD_PREVIEW_DOMAIN',
  ];
  const previous = keys.map((key) => process.env[key]);
  Object.assign(process.env, {
    AUTH_MODE: 'managed-preview',
    VIBEPOD_PREVIEW: '1',
    VIBEPOD_PREVIEW_URL: 'https://preview.example.com',
    VIBEPOD_PREVIEW_DOMAIN: 'preview.example.com',
  });
  try {
    const request = new Request('http://127.0.0.1:3000/collaboration', {
      headers: {
        origin: 'https://writing.preview.example.com',
        'x-forwarded-host': 'writing.preview.example.com',
        'x-forwarded-proto': 'http',
      },
    });
    expect(requestOrigin(request)).toBe('https://writing.preview.example.com');
    expect(requestOrigin(request)).not.toBe('https://other.example.com');
    for (const protocol of ['wss', 'ws', 'https', 'http']) {
      const upgrade = new Request(request.url, {
        headers: {
          origin: 'https://writing.preview.example.com',
          'x-forwarded-host': 'writing.preview.example.com',
          'x-forwarded-proto': protocol,
        },
      });
      expect(requestOrigin(upgrade)).toBe(
        'https://writing.preview.example.com',
      );
    }
    const secureUpgrade = new Request(request.url, {
      headers: {
        'x-forwarded-host': 'other.example.com',
        'x-forwarded-proto': 'wss',
      },
    });
    expect(requestOrigin(secureUpgrade)).toBe('https://other.example.com');
    const invalid = new Request(request.url, {
      headers: {
        'x-forwarded-host': 'other.example.com',
        'x-forwarded-proto': 'file',
      },
    });
    expect(requestOrigin(invalid)).toBe('http://127.0.0.1:3000');
    const foreign = new Request('http://127.0.0.1:3000/collaboration', {
      headers: {
        'x-forwarded-host': 'other.example.com',
        'x-forwarded-proto': 'http',
      },
    });
    expect(requestOrigin(foreign)).toBe('http://other.example.com');
  } finally {
    keys.forEach((key, index) => {
      if (previous[index] === undefined) delete process.env[key];
      else process.env[key] = previous[index];
    });
  }
});
