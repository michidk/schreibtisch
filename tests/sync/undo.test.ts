import { expect, test } from 'bun:test';
import { createServer } from 'node:http';
import WebSocket from 'ws';
import { HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import { createPlateEditor } from 'platejs/react';
import {
  BasicBlocksPlugin,
  BasicMarksPlugin,
} from '@platejs/basic-nodes/react';
import { LinkPlugin } from '@platejs/link/react';
import { YjsPlugin } from '@platejs/yjs/react';
import { HocuspocusProviderWrapper } from '@platejs/yjs';
import * as Y from 'yjs';
import { attachSockets } from '../../scripts/http';
import { createRuntime } from '../../src/server/api';
import { openSession } from '../../src/platform/editor-session';
import {
  formatSelection,
  historyShortcut,
} from '../../src/modules/documents/editor-commands';
import { toMarkdown } from '../../src/modules/documents/schema';

async function waitFor(condition: () => boolean) {
  const deadline = Date.now() + 3000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('Synchronization timed out');
    await Bun.sleep(10);
  }
}

test('production session keyboard and toolbar undo remote agent edits, share redo, and reject offline undo', async () => {
  const previous = process.env.UPSTREAM_TOKEN;
  const token = crypto.randomUUID();
  process.env.UPSTREAM_TOKEN = token;
  const runtime = createRuntime(':memory:');
  const document = runtime.store.createDocument();
  const http = createServer((_req, res) => {
    res.writeHead(404);
    res.end();
  });
  const sockets = attachSockets(http, runtime);
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  const address = http.address();
  if (!address || typeof address === 'string') throw new Error('Missing port');
  class AuthenticatedSocket extends WebSocket {
    constructor(url: string) {
      super(url, { headers: { 'x-schreibtisch-gate': token } });
    }
  }
  const transport = new HocuspocusProviderWebsocket({
    url: `ws://127.0.0.1:${address.port}/collaboration`,
    WebSocketPolyfill: AuthenticatedSocket,
  });
  const doc = new Y.Doc();
  const origin = Symbol('human');
  const editor = createPlateEditor({
    plugins: [
      BasicBlocksPlugin,
      BasicMarksPlugin,
      LinkPlugin,
      YjsPlugin.configure({
        options: {
          ydoc: doc,
          cursors: undefined,
          localOrigin: origin,
          providers: [
            {
              type: 'hocuspocus',
              options: {
                name: `document:${document.id}:g1`,
                websocketProvider: transport,
              },
            },
          ],
        },
      }),
    ],
    skipInitialization: true,
  });
  const errors: string[] = [];
  let connected = false;
  const session = openSession({
    editor,
    doc,
    origin,
    documentId: document.id,
    generation: 1,
    callbacks: {
      onStatus: () => {},
      onConnectionChange: (value) => {
        connected = value;
      },
      onError: (message) => {
        errors.push(message);
      },
    },
  });
  try {
    const wrapper = editor
      .getOptions(YjsPlugin)
      ._providers.find(
        (provider) => provider instanceof HocuspocusProviderWrapper,
      );
    if (!(wrapper instanceof HocuspocusProviderWrapper))
      throw new Error('Missing provider');
    wrapper.provider.attach();
    await session.ready;
    editor.tf.insertText('Author writing', { at: { path: [0, 0], offset: 0 } });
    await session.flush();
    await runtime.sync.edit({
      id: document.id,
      generation: 1,
      mode: 'append',
      markdown: '**Agent** [link](https://example.com)',
      operationId: 'agent-edit',
    });
    await waitFor(() => toMarkdown(editor).includes('**Agent**'));
    const command = historyShortcut({
      key: 'z',
      ctrlKey: true,
      metaKey: false,
      shiftKey: false,
      altKey: false,
    });
    formatSelection(editor, command!);
    await waitFor(() => !toMarkdown(editor).includes('Agent'));
    expect(toMarkdown(editor)).toContain('Author writing');
    await session.history('redo');
    await waitFor(() =>
      toMarkdown(editor).includes('**Agent** [link](https://example.com)'),
    );
    formatSelection(editor, 'undo');
    await waitFor(() => !toMarkdown(editor).includes('Agent'));
    await Promise.all([session.history('undo'), session.history('redo')]);
    await waitFor(() => toMarkdown(editor).includes('Author writing'));
    expect(toMarkdown(editor)).toContain('Author writing');
    expect(toMarkdown(editor)).not.toContain('Agent');
    expect(errors).toEqual([]);
    transport.disconnect();
    await waitFor(() => !connected);
    const before = toMarkdown(editor);
    await expect(session.history('undo')).rejects.toThrow('connect');
    expect(toMarkdown(editor)).toBe(before);
  } finally {
    session.dispose();
    transport.destroy();
    await runtime.close();
    sockets.close();
    await new Promise<void>((resolve) => http.close(() => resolve()));
    if (previous === undefined) delete process.env.UPSTREAM_TOKEN;
    else process.env.UPSTREAM_TOKEN = previous;
  }
}, 15000);
