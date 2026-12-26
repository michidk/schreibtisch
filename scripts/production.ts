import { createServer } from 'node:http';
import { resolve, extname } from 'node:path';
import { createRuntime } from '../src/server/api';
import { attachSockets, serveAPI } from './http';
const runtime = createRuntime();
const root = resolve('dist/client');
const server = createServer((req, res) => {
  if (req.url?.startsWith('/api/')) {
    void serveAPI(req, res, runtime).catch(() => {
      res.writeHead(500);
      res.end('Request failed');
    });
    return;
  }
  void (async () => {
    const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    const path = resolve(root, '.' + decodeURIComponent(pathname));
    if (!path.startsWith(root + '/') && path !== root) {
      res.writeHead(404);
      res.end();
      return;
    }
    let file = Bun.file(path);
    if (
      !(await file.exists()) &&
      (pathname.startsWith('/assets/') || extname(path))
    ) {
      res.writeHead(404, { 'Cache-Control': 'no-store' });
      res.end('Not found');
      return;
    }
    if (!extname(path)) file = Bun.file(resolve(root, 'index.html'));
    if (!(await file.exists())) {
      res.writeHead(404);
      res.end('Build the application first');
      return;
    }
    res.writeHead(200, {
      'Content-Type': file.type,
      'Cache-Control': pathname.startsWith('/assets/')
        ? 'public, max-age=31536000, immutable'
        : 'no-cache',
    });
    res.end(Buffer.from(await file.arrayBuffer()));
  })().catch(() => {
    res.writeHead(500);
    res.end();
  });
});
attachSockets(server, runtime);
server.listen(
  Number(process.env.APP_PORT ?? 3000),
  process.env.APP_HOST ?? '127.0.0.1',
);
const stop = async () => {
  server.close();
  await runtime.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
