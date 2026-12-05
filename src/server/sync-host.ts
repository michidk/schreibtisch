import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';
import { Hocuspocus, type Configuration } from '@hocuspocus/server';

export function createSyncHost(configuration: Partial<Configuration> = {}) {
  const hocuspocus = new Hocuspocus({ quiet: true, ...configuration });
  const http = createServer((_req, res) => {
    res.writeHead(404);
    res.end();
  });
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: 4 * 1024 * 1024,
  });
  http.on('upgrade', (req, socket, head) => {
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers))
      if (value)
        headers.set(key, Array.isArray(value) ? value.join(',') : value);
    const request = new Request(`http://${req.headers.host}${req.url}`, {
      headers,
    });
    sockets.handleUpgrade(req, socket, head, (ws) => {
      const connection = hocuspocus.handleConnection(ws, request);
      ws.on('message', (data) =>
        connection.handleMessage(
          new Uint8Array(
            Buffer.isBuffer(data)
              ? data
              : Array.isArray(data)
                ? Buffer.concat(data)
                : Buffer.from(data),
          ),
        ),
      );
      ws.on('close', () => connection.handleClose());
    });
  });
  return {
    hocuspocus,
    http,
    sockets,
    get webSocketURL() {
      const address = http.address();
      if (!address || typeof address === 'string')
        throw new Error('Not listening');
      return `ws://127.0.0.1:${address.port}`;
    },
    listen: (port: number) =>
      new Promise<void>((resolve) => http.listen(port, '127.0.0.1', resolve)),
    async destroy() {
      hocuspocus.closeConnections();
      hocuspocus.flushPendingStores();
      await hocuspocus.hooks('onDestroy', { instance: hocuspocus });
      sockets.close();
      await new Promise<void>((resolve) => http.close(() => resolve()));
    },
  };
}
