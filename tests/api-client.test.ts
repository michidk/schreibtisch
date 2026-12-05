import { expect, test } from 'bun:test';
import { z } from 'zod';
import { api } from '../src/lib/api';

test('API client explains gateway failures without exposing JSON parser errors', async () => {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch(request) {
      switch (new URL(request.url).pathname) {
        case '/unavailable':
          return new Response('Preview "schreibtisch" is unavailable.', {
            status: 502,
          });
        case '/page':
          return new Response('<html>Sign in</html>');
        case '/error':
          return Response.json(
            { error: 'Image exceeds the size limit' },
            { status: 413 },
          );
        default:
          return Response.json({ ok: true });
      }
    },
  });
  const schema = z.object({ ok: z.boolean() });
  try {
    await expect(api(`${server.url}unavailable`, schema)).rejects.toThrow(
      'temporarily unavailable',
    );
    await expect(api(`${server.url}page`, schema)).rejects.toThrow(
      'unexpected response',
    );
    await expect(api(`${server.url}error`, schema)).rejects.toThrow(
      'Image exceeds the size limit',
    );
    expect(await api(server.url.href, schema)).toEqual({ ok: true });
  } finally {
    await server.stop(true);
  }
});
