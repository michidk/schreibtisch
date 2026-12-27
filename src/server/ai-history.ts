import { tool } from 'ai';
import { z } from 'zod';
import type { Store } from './store';
import type { Collaboration } from './documents';
import { readVersion as readSavedVersion } from './document-history';

export function createHistoryTools({
  store,
  sync,
  documentId,
  runId,
  generation,
  assertCurrent,
  onRestored,
}: {
  store: Store;
  sync: Collaboration;
  documentId: string;
  runId: string;
  generation: () => number;
  assertCurrent: () => unknown;
  onRestored: (generation: number) => void;
}) {
  const inspected = new Set<string>();
  const restoredCalls = new Map<
    string,
    {
      status: 'restored';
      versionId: string;
      generation: number;
      commitRevision: number;
    }
  >();
  return {
    listVersions: tool({
      description:
        'List saved versions of the current document, newest first, with IDs, checkpoint reasons, and timestamps. Use readVersion to inspect a snapshot before restoring it. Follow nextOffset for more versions.',
      inputSchema: z.object({
        limit: z.number().int().min(1).max(100).default(20),
        offset: z.number().int().min(0).default(0),
      }),
      execute: async ({ limit, offset }) => {
        assertCurrent();
        const versions = store.listVersions(documentId);
        const page = versions.slice(offset, offset + limit);
        return {
          versions: page,
          total: versions.length,
          nextOffset:
            offset + page.length < versions.length
              ? offset + page.length
              : null,
        };
      },
    }),
    readVersion: tool({
      description:
        'Read a saved version of the current document as Markdown, including its reason, timestamp, and preceding snapshot for comparison. Does not change the live document.',
      inputSchema: z.object({ versionId: z.string().min(1) }),
      execute: async ({ versionId }) => {
        assertCurrent();
        const version = readSavedVersion(store, documentId, versionId);
        inspected.add(versionId);
        return version;
      },
    }),
    restoreVersion: tool({
      description:
        'Restore a saved version only when the author explicitly asks to restore document history. First inspect the target with readVersion. Replaces document content, checkpoints current live content first, and preserves title, notes, metadata, and chat. Invalidates old block fingerprints and passage references: readDocument again before further edits.',
      inputSchema: z.object({ versionId: z.string().min(1) }),
      execute: async ({ versionId }, { toolCallId }) => {
        assertCurrent();
        const prior = restoredCalls.get(toolCallId);
        if (prior) {
          if (prior.versionId !== versionId)
            throw new Error(
              'Restore call already used for a different version',
            );
          return prior;
        }
        if (!inspected.has(versionId))
          throw new Error(
            'Read the target with readVersion before restoring it',
          );
        const restored = await sync.restore(
          documentId,
          versionId,
          generation(),
          runId,
        );
        onRestored(restored.generation);
        const result = {
          status: 'restored' as const,
          versionId,
          generation: restored.generation,
          commitRevision: restored.commitRevision,
        };
        restoredCalls.set(toolCallId, result);
        return result;
      },
    }),
  };
}
