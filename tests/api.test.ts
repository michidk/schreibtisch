import { test, expect } from 'bun:test';
import { createRuntime } from '../src/server/api';
test('API requires the trusted proxy header and rejects cross-origin writes', async () => {
  process.env.UPSTREAM_TOKEN = 'test-private-gate';
  const runtime = createRuntime(':memory:');
  const call = (
    path: string,
    method = 'GET',
    body?: unknown,
    headers: Record<string, string> = {},
  ) =>
    runtime.api(
      new Request('https://writing.example' + path, {
        method,
        headers: { 'Content-Type': 'application/json', ...headers },
        body: body ? JSON.stringify(body) : undefined,
      }),
    );
  try {
    expect((await call('/api/project-index')).status).toBe(401);
    expect(
      (
        await call(
          '/api/documents',
          'POST',
          {},
          {
            'x-schreibtisch-gate': 'test-private-gate',
            origin: 'https://other.example',
          },
        )
      ).status,
    ).toBe(403);
    const response = await call(
      '/api/documents',
      'POST',
      { title: 'My document' },
      {
        'x-schreibtisch-gate': 'test-private-gate',
        origin: 'https://writing.example',
      },
    );
    expect(response.status).toBe(201);
    const instructions = await call(
      '/api/instructions',
      'PUT',
      { value: 'Keep my voice', revision: 1 },
      { 'x-schreibtisch-gate': 'test-private-gate' },
    );
    expect(instructions.status).toBe(200);
    expect(
      (
        await call(
          '/api/instructions',
          'PUT',
          { value: 'Stale', revision: 1 },
          { 'x-schreibtisch-gate': 'test-private-gate' },
        )
      ).status,
    ).toBe(409);
  } finally {
    await runtime.close();
    delete process.env.UPSTREAM_TOKEN;
  }
});
