import type { IncomingMessage, ServerResponse, Server } from 'node:http';
import { requestOrigin } from '../src/server/request-origin';
import { WebSocketServer } from 'ws';
import { authenticated, type Runtime } from '../src/server/api';

export function attachSockets(server: Server, runtime: Runtime) {
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: 4 * 1024 * 1024,
  });
  server.on('upgrade', (req, socket, head) => {
    if (!req.url?.startsWith('/collaboration')) return;
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers))
      if (v) headers.set(k, Array.isArray(v) ? v.join(',') : v);
    const proto =
      headers.get('x-forwarded-proto') === 'https' ? 'https' : 'http';
    const request = new Request(`${proto}://${req.headers.host}${req.url}`, {
      headers,
    });
    if (
      !authenticated(headers) ||
      (headers.get('origin') &&
        headers.get('origin') !== requestOrigin(request))
    ) {
      console.warn('Collaboration handshake rejected', {
        origin: headers.get('origin'),
        expectedOrigin: requestOrigin(request),
        forwardedHost: headers.get('x-forwarded-host'),
        forwardedProto: headers.get('x-forwarded-proto'),
        authenticated: authenticated(headers),
      });
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    sockets.handleUpgrade(req, socket, head, (ws) => {
      const c = runtime.sync.hocuspocus.handleConnection(ws, request);
      ws.on('message', (data) =>
        c.handleMessage(
          new Uint8Array(
            Buffer.isBuffer(data)
              ? data
              : Array.isArray(data)
                ? Buffer.concat(data)
                : Buffer.from(data),
          ),
        ),
      );
      ws.on('close', () => c.handleClose());
    });
  });
  return sockets;
}
export async function serveAPI(
  req: IncomingMessage,
  res: ServerResponse,
  runtime: Runtime,
) {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers))
    if (v) headers.set(k, Array.isArray(v) ? v.join(',') : v);
  const voiceUpload =
    req.method === 'POST' &&
    /^\/api\/documents\/[^/]+\/voice(?:\?|$)/.test(req.url ?? '');
  const bodyLimit = voiceUpload ? 15_000_000 : 2_000_000;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > bodyLimit) {
      res.writeHead(413, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Request is too large.' }));
      return;
    }
    chunks.push(Buffer.from(chunk));
  }
  const controller = new AbortController();
  res.on('close', () => controller.abort());
  const method = req.method ?? 'GET';
  const proto = headers.get('x-forwarded-proto') === 'https' ? 'https' : 'http';
  const request = new Request(`${proto}://${req.headers.host}${req.url}`, {
    method,
    headers,
    signal: controller.signal,
    ...(!['GET', 'HEAD'].includes(method)
      ? { body: Buffer.concat(chunks) }
      : {}),
  });
  const response = await runtime.api(request);
  res.writeHead(response.status, Object.fromEntries(response.headers));
  if (!response.body) {
    res.end();
    return;
  }
  const reader = response.body.getReader();
  try {
    while (!controller.signal.aborted) {
      const part = await reader.read();
      if (part.done) break;
      if (!res.write(Buffer.from(part.value)))
        await new Promise<void>((resolve) => res.once('drain', resolve));
    }
  } catch {
  } finally {
    await reader.cancel().catch(() => {});
    res.end();
  }
}
