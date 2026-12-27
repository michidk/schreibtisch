import { tool } from 'ai';
import { z } from 'zod';
import type { Collaboration } from './documents';
import type { UndoAction } from '../modules/documents/undo-history';

export function createUndoTools({
  sync,
  documentId,
  runId,
  generation,
  assertCurrent,
}: {
  sync: Collaboration;
  documentId: string;
  runId: string;
  generation: () => number;
  assertCurrent: () => unknown;
}) {
  let inspected: { generation: number; revision: number } | undefined;
  const actionTool = (action: UndoAction) =>
    tool({
      description: `${action === 'undo' ? 'Undo' : 'Redo'} the latest shared document-content change, including author or agent edits, only when requested. First inspect readUndoHistory and readDocument; this is not limited to this agent's edits. Refuses if the document has changed since inspection. Read both again after applying. Does not restore snapshots, change metadata, or switch document generations.`,
      inputSchema: z.object({}),
      execute: async (_input, { toolCallId }) => {
        assertCurrent();
        if (!inspected || inspected.generation !== generation())
          throw new Error(
            'Read readUndoHistory before undoing or redoing document changes',
          );
        const result = await sync.changeHistory({
          id: documentId,
          generation: generation(),
          action,
          operationId: `${runId}:${toolCallId}`,
          expectedRevision: inspected.revision,
        });
        return result.status === 'conflict'
          ? {
              ...result,
              message:
                'The document changed. Read readUndoHistory and readDocument again before retrying.',
            }
          : result;
      },
    });
  return {
    readUndoHistory: tool({
      description:
        'Inspect the latest 20 undoable and redoable shared document-content changes, newest first, including author and agent changes. Retains the inspected revision for safe undo/redo. History is session-scoped, expires after 30 minutes without connections or edits, and resets on server restart or version restoration; use listVersions for saved history. Read document source separately with readDocument.',
      inputSchema: z.object({}),
      execute: async () => {
        assertCurrent();
        const history = await sync.readUndoHistory(documentId, generation());
        inspected = { generation: generation(), revision: history.revision };
        return history;
      },
    }),
    undoDocument: actionTool('undo'),
    redoDocument: actionTool('redo'),
  };
}
