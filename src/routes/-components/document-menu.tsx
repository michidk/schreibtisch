import { ActionTooltip } from '../../components/action-tooltip';
import { useState, type ReactNode } from 'react';
import { ContextMenu } from '@base-ui/react/context-menu';
import { useQueryClient } from '@tanstack/react-query';
import { api, listDocumentSchema, okSchema } from '../../lib/api';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { LearnWritingStyle } from './learn-writing-style';

export function DocumentMenu({
  document,
  aiAvailable,
  onDuplicate,
  beforeAction,
  onError,
  children,
}: {
  document: { id: string; title: string };
  aiAvailable: boolean;
  onDuplicate: (id: string) => void;
  beforeAction: () => Promise<void>;
  onError: (message: string) => void;
  children: ReactNode;
}) {
  const client = useQueryClient();
  const [learning, setLearning] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await beforeAction();
      await action();
      void client.invalidateQueries();
    } catch (error) {
      onError(
        error instanceof Error ? error.message : 'Document action failed',
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <ContextMenu.Root>
        <ContextMenu.Trigger className="document-menu-trigger">
          {children}
        </ContextMenu.Trigger>
        <ContextMenu.Portal>
          <ContextMenu.Positioner className="z-50">
            <ContextMenu.Popup className="selection-menu">
              <ActionTooltip
                capability="ai"
                label="Learn writing style…"
                description="Analyze this document and create or update the project writing style."
                side="right"
              >
                <ContextMenu.Item
                  disabled={busy || !aiAvailable}
                  onClick={() => void run(async () => setLearning(true))}
                >
                  Learn writing style…
                </ContextMenu.Item>
              </ActionTooltip>
              <ContextMenu.Item
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const copy = await api(
                      `/api/documents/${document.id}/duplicate`,
                      listDocumentSchema,
                      { method: 'POST' },
                    );
                    await client.invalidateQueries({
                      queryKey: ['project-index'],
                    });
                    onDuplicate(copy.id);
                  })
                }
              >
                Duplicate
              </ContextMenu.Item>
              <ContextMenu.Item
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await api(
                      `/api/documents/${document.id}/archive`,
                      okSchema,
                      { method: 'POST' },
                    );
                  })
                }
              >
                Archive
              </ContextMenu.Item>
              <ContextMenu.Item
                disabled={busy}
                onClick={() => setDeleting(true)}
              >
                Delete…
              </ContextMenu.Item>
            </ContextMenu.Popup>
          </ContextMenu.Positioner>
        </ContextMenu.Portal>
      </ContextMenu.Root>
      {learning && (
        <LearnWritingStyle
          documentId={document.id}
          title={document.title}
          onClose={() => setLearning(false)}
        />
      )}
      <Dialog
        open={deleting}
        onOpenChange={(open) => {
          if (!busy) setDeleting(open);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete permanently?</DialogTitle>
          </DialogHeader>
          <p>
            “{document.title}”, its versions, conversations, notes and images
            will be deleted. This cannot be undone.
          </p>
          <div className="dialog-actions">
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => setDeleting(false)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await api(`/api/documents/${document.id}/archive`, okSchema, {
                    method: 'POST',
                  });
                  await api(`/api/documents/${document.id}`, okSchema, {
                    method: 'DELETE',
                  });
                  setDeleting(false);
                })
              }
            >
              {busy ? 'Deleting…' : 'Delete document'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
