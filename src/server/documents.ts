import {
  resolveChatPassage,
  type ChatPassage,
} from '../modules/documents/chat-passage';
import { RangeApi } from 'platejs';
import { captureChatResources } from '../modules/documents/chat-resources';
import {
  captureTextHighlight,
  type highlightTextInputSchema,
} from '../modules/documents/text-highlight';
import { Hocuspocus, type Document } from '@hocuspocus/server';
import { bindDocument } from '../modules/documents/binding';
import * as Y from 'yjs';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { AppError, type Store } from './store';
import { documents } from './db/schema';
import {
  createDocumentEditor,
  fingerprint,
  fromMarkdown,
  withBlockIds,
  toMarkdown,
  parseBody,
} from '../modules/documents/schema';

export const roomName = (id: string, generation: number) =>
  `document:${id}:g${generation}`;
const roomSchema = z.string().regex(/^document:[a-f0-9-]+:g[1-9][0-9]*$/);
function parseRoom(name: string) {
  roomSchema.parse(name);
  const parts = name.split(':');
  return { id: parts[1]!, generation: Number(parts[2]!.slice(1)) };
}
export function createCollaboration(store: Store) {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const lastCheckpoint = new Map<string, number>();
  const commit = (document: Document) => {
    const { id, generation } = parseRoom(document.name),
      d = store.row(id);
    if (d.generation !== generation || d.archived)
      throw new AppError(409, 'Document is no longer editable');
    const state = Buffer.from(Y.encodeStateAsUpdate(document));
    if (!state.equals(d.state)) {
      store.db
        .update(documents)
        .set({
          state,
          commitRevision: d.commitRevision + 1,
          updatedAt: Date.now(),
          savedAt: Date.now(),
        })
        .where(eq(documents.id, id))
        .run();
    }
    const current = store.row(id);
    return { commitRevision: current.commitRevision, savedAt: current.savedAt };
  };
  const hocuspocus = new Hocuspocus({
    quiet: true,
    debounce: 500,
    maxDebounce: 2000,
    async onLoadDocument({ document, documentName }) {
      const { id, generation } = parseRoom(documentName);
      const d = store.row(id);
      if (d.archived || d.generation !== generation)
        throw new Error('Document no longer available');
      Y.applyUpdate(document, d.state);
    },
    async onStoreDocument({ document }) {
      const key = parseRoom(document.name);
      const current = store.db
        .select()
        .from(documents)
        .where(eq(documents.id, key.id))
        .get();
      if (!current) return;
      if (current.generation !== key.generation || current.archived) return;
      try {
        commit(document);
      } catch (e) {
        document.broadcastStateless(
          JSON.stringify({
            type: 'save-error',
            message: e instanceof Error ? e.message : 'Save failed',
          }),
        );
        throw e;
      }
    },
    async onChange({ documentName }) {
      const { id } = parseRoom(documentName);
      const now = Date.now();
      if (!lastCheckpoint.has(id)) lastCheckpoint.set(id, now);
      if (now - lastCheckpoint.get(id)! > 300000) {
        store.checkpoint(id, 'Writing checkpoint');
        lastCheckpoint.set(id, now);
      }
      const previous = timers.get(id);
      if (previous) clearTimeout(previous);
      timers.set(
        id,
        setTimeout(() => {
          timers.delete(id);
          try {
            store.checkpoint(id, 'Writing checkpoint');
          } catch {}
        }, 30000),
      );
    },
    async onStateless({ document, connection, payload }) {
      let input: unknown;
      try {
        input = JSON.parse(payload);
      } catch {
        return;
      }
      const message = z
        .object({ type: z.literal('flush'), requestId: z.string().max(100) })
        .safeParse(input);
      if (!message.success) return;
      try {
        const receipt = commit(document);
        connection.sendStateless(
          JSON.stringify({
            type: 'saved',
            requestId: message.data.requestId,
            ...receipt,
          }),
        );
      } catch (e) {
        connection.sendStateless(
          JSON.stringify({
            type: 'save-error',
            message: e instanceof Error ? e.message : 'Save failed',
          }),
        );
      }
    },
  });
  const openDocument = async (id: string, generation: number) => {
    const d = store.row(id);
    if (d.archived || d.generation !== generation)
      throw new AppError(409, 'Document changed or archived');
    return hocuspocus.openDirectConnection(roomName(id, generation));
  };
  const withEditor = async <T>(
    id: string,
    generation: number,
    fn: (
      editor: ReturnType<typeof bindDocument>['editor'],
      document: Document,
      flush: () => void,
      origin: symbol,
    ) => T,
  ) => {
    const connection = await openDocument(id, generation);
    const document = connection.document!;
    const binding = bindDocument(document);
    try {
      return fn(binding.editor, document, binding.flush, binding.origin);
    } finally {
      binding.disconnect();
      await connection.disconnect();
    }
  };
  return {
    hocuspocus,
    commit,
    openDocument,
    async highlightText(
      id: string,
      generation: number,
      targets: z.infer<typeof highlightTextInputSchema>['targets'],
    ) {
      return withEditor(id, generation, (editor) =>
        captureTextHighlight(editor, id, generation, targets),
      );
    },
    async read(id: string, generation: number) {
      return withEditor(id, generation, (editor, doc) => ({
        revision: commit(doc).commitRevision,
        blocks: editor.children,
        markdown: toMarkdown(editor),
      }));
    },
    async readPassage(passage: ChatPassage) {
      return withEditor(passage.documentId, passage.generation, (editor) => {
        const range = resolveChatPassage(editor, passage);
        const [start, end] = RangeApi.edges(range);
        const blocks = editor.children.slice(
          Math.max(0, start.path[0]! - 1),
          end.path[0]! + 2,
        );
        const fragment = editor.api.fragment(range);
        return {
          id: passage.id,
          sourceFormat: 'markdown' as const,
          text: passage.text,
          markdown: toMarkdown(createDocumentEditor(parseBody(fragment))),
          fingerprint: fingerprint(fragment),
          resources: captureChatResources(editor.api.fragment(range)),
          surroundingMarkdown: toMarkdown(createDocumentEditor(blocks)),
        };
      });
    },
    async editPassage(
      passage: ChatPassage,
      markdown: string,
      operationId: string,
      expectedFingerprint?: string,
    ) {
      return withEditor(
        passage.documentId,
        passage.generation,
        (editor, doc, flush, origin) => {
          const operations = doc.getMap('operations');
          if (operations.has(operationId))
            return { status: 'applied', duplicate: true, ...commit(doc) };
          const range = resolveChatPassage(editor, passage);
          if (
            expectedFingerprint !== undefined &&
            fingerprint(editor.api.fragment(range)) !== expectedFingerprint
          )
            throw new Error(
              'The referenced passage changed. Read it again before editing it.',
            );
          const nodes = withBlockIds(fromMarkdown(markdown));
          commit(doc);
          store.checkpoint(passage.documentId, 'Before AI passage edit');
          doc.transact(() => {
            editor.tf.select(range);
            editor.tf.insertFragment(nodes);
            flush();
            operations.set(operationId, { at: Date.now() });
          }, origin);
          const receipt = commit(doc);
          store.checkpoint(passage.documentId, 'AI passage edit');
          store.emit('documents', passage.documentId);
          return { status: 'applied', ...receipt };
        },
      );
    },
    async edit(input: {
      id: string;
      generation: number;
      operationId: string;
      blockId?: string;
      expectedFingerprint?: string;
      markdown: string;
      mode: 'replace' | 'append';
    }) {
      return withEditor(
        input.id,
        input.generation,
        (editor, doc, flush, origin) => {
          commit(doc);
          const operations = doc.getMap('operations');
          if (operations.has(input.operationId))
            return { status: 'applied', ...commit(doc), duplicate: true };
          const index = input.blockId
            ? editor.children.findIndex((n) => n.id === input.blockId)
            : -1;
          if (
            input.mode === 'replace' &&
            (index < 0 ||
              fingerprint(editor.children[index]) !== input.expectedFingerprint)
          )
            return { status: 'conflict', blocks: editor.children };
          store.checkpoint(input.id, 'Before AI edit');
          const nodes = withBlockIds(fromMarkdown(input.markdown));
          doc.transact(() => {
            if (input.mode === 'replace') {
              editor.tf.removeNodes({ at: [index] });
              editor.tf.insertNodes(nodes, { at: [index] });
            } else
              editor.tf.insertNodes(nodes, { at: [editor.children.length] });
            flush();
            operations.set(input.operationId, { at: Date.now() });
          }, origin);
          const receipt = commit(doc);
          store.checkpoint(input.id, 'AI edit');
          store.emit('documents', input.id);
          return { status: 'applied', ...receipt };
        },
      );
    },
    async restore(
      id: string,
      versionId: string,
      generation: number,
      preserveRunId?: string,
    ) {
      const connection = await openDocument(id, generation);
      try {
        commit(connection.document!);
        const restored = store.restore(
          id,
          versionId,
          generation,
          preserveRunId,
        );
        hocuspocus.closeConnections(roomName(id, generation));
        return restored;
      } finally {
        await connection.disconnect().catch(() => {});
      }
    },
    async close() {
      for (const timer of timers.values()) clearTimeout(timer);
      hocuspocus.closeConnections();
      for (const doc of hocuspocus.documents.values()) {
        try {
          commit(doc);
        } catch {}
      }
      hocuspocus.flushPendingStores();
      await hocuspocus.hooks('onDestroy', { instance: hocuspocus });
    },
  };
}
export type Collaboration = ReturnType<typeof createCollaboration>;
