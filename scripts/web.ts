import { createServer } from 'vite';
import { Server } from 'node:http';
import { createRuntime } from '../src/server/api';
import { attachSockets, serveAPI } from './http';
const runtime = createRuntime();
const vite = await createServer({
  plugins: [
    {
      name: 'schreibtisch-api',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.url?.startsWith('/api/'))
            void serveAPI(req, res, runtime).catch(() => {
              res.writeHead(500);
              res.end('Request failed');
            });
          else next();
        });
      },
    },
  ],
  server: {
    host: '127.0.0.1',
    port: Number(process.env.APP_PORT ?? 3000),
    strictPort: true,
  },
});
if (!(vite.httpServer instanceof Server))
  throw new Error('An HTTP server is required');
attachSockets(vite.httpServer, runtime);
await vite.listen();
const stop = async () => {
  await vite.close();
  await runtime.close();
  process.exit(0);
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
