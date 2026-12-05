import { test, expect } from 'bun:test';
import { createSyncHost } from '../../src/server/sync-host';
import { HocuspocusProvider } from '@hocuspocus/provider';
import * as Y from 'yjs';
import { slateNodesToInsertDelta } from '@slate-yjs/core';
import { bindDocument } from '../../src/modules/documents/binding';
import {
  createDocumentEditor,
  toMarkdown,
} from '../../src/modules/documents/schema';

const waitFor = async (condition: () => boolean) => {
  const end = Date.now() + 4000;
  while (!condition()) {
    if (Date.now() > end) throw new Error('Synchronization timed out');
    await Bun.sleep(10);
  }
};

test('Plate clients and a headless server editor converge through real Hocuspocus updates', async () => {
  const server = createSyncHost({
    onLoadDocument: async ({ document }) => {
      document
        .get('content', Y.XmlText)
        .applyDelta(
          slateNodesToInsertDelta(
            createDocumentEditor([
              { type: 'p', id: 'first', children: [{ text: 'Hello' }] },
            ]).children,
          ),
        );
    },
  });
  await server.listen(0);
  const docs = [new Y.Doc(), new Y.Doc()];
  const providers = docs.map(
    (document) =>
      new HocuspocusProvider({
        url: server.webSocketURL,
        name: 'document:one:g1',
        document,
      }),
  );
  const bindings: ReturnType<typeof bindDocument>[] = [];
  const editors: ReturnType<typeof bindDocument>['editor'][] = [];
  try {
    await waitFor(() => providers.every((p) => p.isSynced));
    docs.forEach((doc) => {
      const b = bindDocument(doc);
      bindings.push(b);
      editors.push(b.editor);
    });
    editors[0]!.tf.insertText(' world', { at: { path: [0, 0], offset: 5 } });
    bindings[0]!.flush();
    await waitFor(() =>
      JSON.stringify(editors[1]!.children).includes('Hello world'),
    );
    const direct =
      await server.hocuspocus.openDirectConnection('document:one:g1');
    const binding = bindDocument(direct.document!);
    const headless = binding.editor;
    headless.tf.insertNodes(
      { type: 'h2', id: 'second', children: [{ text: 'A heading' }] },
      { at: [1] },
    );
    binding.flush();
    await waitFor(() =>
      editors.every((e) => JSON.stringify(e.children).includes('A heading')),
    );
    expect(editors[0]!.children).toEqual(editors[1]!.children);
    expect(toMarkdown(editors[1]!)).toContain('## A heading');
    binding.disconnect();
    await direct.disconnect();
  } finally {
    bindings.forEach((b) => b.disconnect());
    providers.forEach((p) => {
      p.destroy();
      p.configuration.websocketProvider.destroy();
    });
    docs.forEach((d) => d.destroy());
    await server.destroy();
  }
});
