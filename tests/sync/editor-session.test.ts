import { test, expect } from 'bun:test';
import { createPlateEditor } from 'platejs/react';
import {
  BasicBlocksPlugin,
  BasicMarksPlugin,
} from '@platejs/basic-nodes/react';
import { YjsPlugin } from '@platejs/yjs/react';
import * as Y from 'yjs';
import { createSyncHost } from '../../src/server/sync-host';
import { openSession } from '../../src/platform/editor-session';

test('production editor session connects, acknowledges saves and disposes its transport', async () => {
  const host = createSyncHost({
    onStateless: async ({ connection, payload }) => {
      const request = JSON.parse(payload);
      connection.sendStateless(
        JSON.stringify({ type: 'saved', requestId: request.requestId }),
      );
    },
  });
  await host.listen(0);
  const doc = new Y.Doc();
  const origin = Symbol('human');
  const editor = createPlateEditor({
    plugins: [
      BasicBlocksPlugin,
      BasicMarksPlugin,
      YjsPlugin.configure({
        options: {
          ydoc: doc,
          cursors: undefined,
          localOrigin: origin,
          providers: [
            {
              type: 'hocuspocus',
              options: { url: host.webSocketURL, name: 'document:session:g1' },
            },
          ],
        },
      }),
    ],
    skipInitialization: true,
  });
  const errors: string[] = [];
  let connected = false;
  let status = '';
  const session = openSession({
    editor,
    doc,
    origin,
    documentId: 'session',
    generation: 1,
    callbacks: {
      onStatus: (value) => {
        status = value;
      },
      onConnectionChange: (value) => {
        connected = value;
      },
      onError: (value) => {
        errors.push(value);
      },
    },
  });
  try {
    await session.ready;
    expect(connected).toBe(true);
    editor.tf.insertText('An acknowledged change', {
      at: { path: [0, 0], offset: 0 },
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    await session.flush();
    expect(status).toBe('Saved');
    expect(errors).toEqual([]);
    expect(editor.children[0]?.children[0]?.text).toBe(
      'An acknowledged change',
    );
  } finally {
    session.dispose();
    await host.destroy();
  }
}, 10000);
