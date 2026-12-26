import { z } from 'zod';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import WebSocket from 'ws';
import {
  HocuspocusProvider,
  HocuspocusProviderWebsocket,
} from '@hocuspocus/provider';
import * as Y from 'yjs';
import { bindDocument } from '../src/modules/documents/binding';
const dir = mkdtempSync(join(tmpdir(), 'schreibtisch-production-'));
const token = crypto.randomUUID();
const managed = process.env.SMOKE_MANAGED_GATEWAY === '1';
const transportHeaders: Record<string, string> = managed
  ? {
      origin: 'https://writing.example',
      'x-forwarded-host': 'writing.example',
      'x-forwarded-proto': 'https',
    }
  : { 'x-schreibtisch-gate': token };
const port = await new Promise<number>((resolve) => {
  const s = createServer();
  s.listen(0, '127.0.0.1', () => {
    const a = s.address();
    if (!a || typeof a === 'string') throw new Error('No port');
    s.close(() => resolve(a.port));
  });
});
const child = Bun.spawn(['bun', 'scripts/production.ts'], {
  env: {
    ...process.env,
    APP_PORT: String(port),
    DATA_DIR: dir,
    AUTH_MODE: managed ? 'managed-preview' : 'header',
    VIBEPOD_PREVIEW: managed ? '1' : '',
    UPSTREAM_TOKEN: token,
    AI_API_KEY: '',
  },
  stdout: 'ignore',
  stderr: 'inherit',
});
const base = `http://127.0.0.1:${port}`;
let provider: HocuspocusProvider | undefined;
let binding: ReturnType<typeof bindDocument> | undefined;
const doc = new Y.Doc();
const wait = async (test: () => boolean) => {
  const end = Date.now() + 8000;
  while (!test()) {
    if (Date.now() > end) throw new Error('Timed out');
    await Bun.sleep(20);
  }
};
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try {
      ready = (await fetch(base + '/api/health')).ok;
      if (ready) break;
    } catch {}
    await Bun.sleep(40);
  }
  if (!ready) throw new Error('Production server failed to start');
  const call = (path: string, method = 'GET', body?: unknown) =>
    fetch(base + path, {
      method,
      headers: {
        ...transportHeaders,
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  if (!managed && (await fetch(base + '/api/project-index')).status !== 401)
    throw new Error('Unauthenticated API was accessible');
  const html = await (await fetch(base)).text();
  if (!html.includes('Schreibtisch'))
    throw new Error('Production HTML missing');
  if (
    !html.includes('aria-label="Loading document"') ||
    !html.includes('aria-busy="true"')
  )
    throw new Error(
      'Initial HTML must include the loading shell before JavaScript runs',
    );
  if (html.includes('A place for your next document.'))
    throw new Error('Initial HTML must not flash the empty-document state');
  for (const pathname of [
    '/assets/missing-build.js',
    '/assets/missing-build.css',
    '/assets/missing-build',
    '/missing-icon.svg',
  ]) {
    const response = await fetch(base + pathname);
    if (
      response.status !== 404 ||
      response.headers.get('cache-control') !== 'no-store' ||
      (await response.text()).includes('<html')
    )
      throw new Error(
        `Missing static file must return an uncacheable 404: ${pathname}`,
      );
  }
  const assetPath = html.match(/src="(\/assets\/[^"\s]+\.js)"/)?.[1];
  if (!assetPath) throw new Error('Production entry script missing');
  const asset = await fetch(base + assetPath);
  if (
    !asset.ok ||
    !asset.headers.get('content-type')?.includes('javascript') ||
    asset.headers.get('cache-control') !== 'public, max-age=31536000, immutable'
  )
    throw new Error('Existing build assets must retain immutable caching');
  if (
    managed &&
    (
      await fetch(base + '/api/documents', {
        method: 'POST',
        headers: {
          ...transportHeaders,
          origin: 'https://other.example',
          'content-type': 'application/json',
        },
        body: '{}',
      })
    ).status !== 403
  )
    throw new Error('Foreign origin was accepted');
  const created = await call('/api/documents', 'POST', {
    title: 'Production check',
  });
  const d = z.object({ id: z.string() }).parse(await created.json());
  const settingsPage = await fetch(
    `${base}/documents/${d.id}/settings?section=Metadata`,
  );
  if (!settingsPage.ok || !(await settingsPage.text()).includes('Schreibtisch'))
    throw new Error(
      `Standalone document settings route did not load: HTTP ${settingsPage.status}, ${settingsPage.url}`,
    );

  const audio = new FormData();
  audio.set(
    'audio',
    new Blob([new Uint8Array(2_100_000)], { type: 'audio/webm' }),
    'voice.webm',
  );
  audio.set('context', JSON.stringify({ target: 'document' }));
  const voice = await fetch(`${base}/api/documents/${d.id}/voice`, {
    method: 'POST',
    headers: transportHeaders,
    body: audio,
  });
  if (
    voice.status !== 503 ||
    !(await voice.text()).includes('Configure a provider')
  )
    throw new Error(
      'Voice upload must reach transcription configuration instead of the ordinary JSON body limit',
    );
  const png =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0uUAAAAASUVORK5CYII=';
  const imageResponse = await call(`/api/documents/${d.id}/images`, 'POST', {
    source: `data:image/png;base64,${png}`,
    name: 'Pasted image',
  });
  if (imageResponse.status !== 201)
    throw new Error('Clipboard image upload failed');
  const image = z.object({ url: z.string() }).parse(await imageResponse.json());
  const imageFile = await call(image.url);
  if (
    imageFile.headers.get('content-type') !== 'image/png' ||
    !Buffer.from(await imageFile.arrayBuffer()).equals(
      Buffer.from(png, 'base64'),
    )
  )
    throw new Error('Stored clipboard image changed');
  class AuthenticatedSocket extends WebSocket {
    constructor(address: string) {
      super(address, {
        headers: {
          ...transportHeaders,
          ...(managed ? { 'x-forwarded-proto': 'wss' } : {}),
        },
      });
    }
  }
  provider = new HocuspocusProvider({
    websocketProvider: new HocuspocusProviderWebsocket({
      url: base.replace('http', 'ws') + '/collaboration',
      WebSocketPolyfill: AuthenticatedSocket,
    }),
    name: `document:${d.id}:g1`,
    document: doc,
  });
  provider.attach();
  await wait(() => !!provider?.isSynced);
  binding = bindDocument(doc);
  binding.editor.tf.insertText('Production transport works', {
    at: { path: [0, 0], offset: 0 },
  });
  binding.flush();
  await wait(() => !provider?.hasUnsyncedChanges);
  let saved = false;
  provider.on('stateless', ({ payload }: { payload: string }) => {
    const message = JSON.parse(payload);
    if (message.type === 'saved' && message.requestId === 'smoke') saved = true;
  });
  provider.sendStateless(JSON.stringify({ type: 'flush', requestId: 'smoke' }));
  await wait(() => saved);
  if (
    !(await (await call(`/api/documents/${d.id}/export`)).text()).includes(
      'Production transport works',
    )
  )
    throw new Error('Committed Markdown differs');
  await call(`/api/documents/${d.id}/archive`, 'POST', {});
  if (!(await (await call('/api/archived')).text()).includes(d.id))
    throw new Error('Archive missing');
  await call(`/api/documents/${d.id}/unarchive`, 'POST', {});
  await call(`/api/documents/${d.id}/archive`, 'POST', {});
  if (!(await call(`/api/documents/${d.id}`, 'DELETE')).ok)
    throw new Error('Delete failed');
  console.log(
    'Production smoke passed: static HTML, document settings route, API authentication, WebSocket synchronization, SQLite save acknowledgement, Markdown export, archive/restore/delete.',
  );
} finally {
  binding?.disconnect();
  provider?.destroy();
  provider?.configuration.websocketProvider.destroy();
  doc.destroy();
  child.kill();
  await child.exited;
  rmSync(dir, { recursive: true, force: true });
}
