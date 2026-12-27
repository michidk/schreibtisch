import { ActionTooltip } from '../../components/action-tooltip';
import { downloadExport } from '../../lib/download-export';
import { IconButton } from '../../components/icon-button';
import { diffWordsWithSpace } from 'diff';
import { Markdown } from '../../components/markdown';
import { Skeleton } from '../../components/ui/skeleton';
import { ScrollArea } from '../../components/ui/scroll-area';
import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { ArchiveRestore, Trash2, Download, Maximize2 } from 'lucide-react';
import {
  api,
  versionsSchema,
  versionDetailSchema,
  okSchema,
  type Document,
} from '../../lib/api';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';

type HistoryProps = {
  document: Document;
  flush: () => Promise<void>;
  initialVersionId?: string | null;
};

export function VersionHistory({
  open,
  onClose,
  ...props
}: HistoryProps & {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value) onClose();
      }}
    >
      <DialogContent className="document-history-dialog">
        <DialogHeader>
          <DialogTitle>Document history</DialogTitle>
        </DialogHeader>
        {open && <HistoryBrowser {...props} onRestored={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

export function HistoryPane(
  props: HistoryProps & { onExpand: (versionId: string | null) => void },
) {
  return (
    <ScrollArea className="pane-scroll">
      <HistoryBrowser {...props} compact />
    </ScrollArea>
  );
}

function HistoryBrowser({
  document,
  flush,
  initialVersionId,
  compact = false,
  onExpand,
  onRestored,
}: HistoryProps & {
  compact?: boolean;
  onExpand?: (versionId: string | null) => void;
  onRestored?: () => void;
}) {
  const [selected, setSelected] = useState<string | null>(
    initialVersionId ?? null,
  );
  const [mode, setMode] = useState<'changes' | 'document'>('changes');
  const [confirmRestore, setConfirmRestore] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const client = useQueryClient();
  const versions = useQuery({
    queryKey: ['versions', document.id],
    queryFn: async () => {
      await flush();
      return api(`/api/documents/${document.id}/versions`, versionsSchema);
    },
  });
  const versionId =
    selected && versions.data?.some((version) => version.id === selected)
      ? selected
      : versions.data?.[0]?.id;
  const detail = useQuery({
    queryKey: ['version-detail', document.id, versionId],
    queryFn: () =>
      api(
        `/api/documents/${document.id}/versions/${versionId}`,
        versionDetailSchema,
      ),
    enabled: !!versionId,
    staleTime: Infinity,
  });
  const changes = useMemo(
    () =>
      detail.data
        ? diffWordsWithSpace(
            detail.data.previous?.markdown ?? '',
            detail.data.markdown,
          )
        : [],
    [detail.data],
  );
  const added = changes
    .filter((change) => change.added)
    .reduce(
      (count, change) => count + (change.value.match(/\S+/g)?.length ?? 0),
      0,
    );
  const removed = changes
    .filter((change) => change.removed)
    .reduce(
      (count, change) => count + (change.value.match(/\S+/g)?.length ?? 0),
      0,
    );
  const action = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (error) {
      setError(
        error instanceof Error ? error.message : 'Could not update history',
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={compact ? 'history-browser is-compact' : 'history-browser'}>
      {compact && (
        <div className="history-pane-heading">
          <h2>
            History <span className="count">{versions.data?.length ?? 0}</span>
          </h2>
          <IconButton
            aria-label="Expand document history"
            description="Compare complete snapshots, restore content, or export a version with its images."
            onClick={() => onExpand?.(versionId ?? null)}
          >
            <Maximize2 />
          </IconButton>
        </div>
      )}
      <div className="history-heading">
        <p>Saved document versions. Select one to see what changed.</p>
        <ActionTooltip
          label="Save checkpoint"
          description="Save the current document content as a version you can restore or export later."
        >
          <Button
            size="sm"
            variant="secondary"
            disabled={busy || versions.isPending}
            onClick={() =>
              void action(async () => {
                await flush();
                const saved = await api(
                  `/api/documents/${document.id}/versions`,
                  versionsSchema,
                  { method: 'POST', body: {} },
                );
                client.setQueryData(['versions', document.id], saved);
                setSelected(saved[0]?.id ?? null);
                setConfirmRestore(null);
              })
            }
          >
            Save checkpoint
          </Button>
        </ActionTooltip>
      </div>
      {(error || versions.error) && (
        <p role="alert" className="field-conflict">
          {error || versions.error?.message}
        </p>
      )}
      <div className="history-layout">
        <ScrollArea className="history-timeline" contentStyle={{ minWidth: 0 }}>
          {versions.isPending && <Skeleton className="h-32 w-full" />}
          {versions.data?.length === 0 && (
            <p className="pane-hint">
              No snapshots yet. Save a checkpoint to begin.
            </p>
          )}
          <nav aria-label="Document versions">
            {versions.data?.map((version) => (
              <button
                key={version.id}
                type="button"
                className="history-version"
                aria-current={version.id === versionId ? 'true' : undefined}
                disabled={busy}
                onClick={() => {
                  setSelected(version.id);
                  setConfirmRestore(null);
                  setError('');
                }}
              >
                <strong>{version.reason}</strong>
                <time dateTime={new Date(version.createdAt).toISOString()}>
                  {new Date(version.createdAt).toLocaleString()}
                </time>
              </button>
            ))}
          </nav>
        </ScrollArea>
        <section
          className="history-content"
          aria-label="Version details"
          aria-busy={detail.isFetching}
        >
          {detail.isPending && !!versionId && (
            <Skeleton className="h-60 w-full" />
          )}
          {detail.error && (
            <p role="alert" className="field-conflict">
              {detail.error.message}{' '}
              <Button
                size="xs"
                variant="ghost"
                onClick={() => void detail.refetch()}
              >
                Retry
              </Button>
            </p>
          )}
          {detail.data && (
            <>
              <div className="history-detail-heading">
                <div>
                  <strong>{detail.data.reason}</strong>
                  <time
                    className="history-selected-time"
                    dateTime={new Date(detail.data.createdAt).toISOString()}
                  >
                    {new Date(detail.data.createdAt).toLocaleString()}
                  </time>
                  <p className="pane-hint">
                    {detail.data.previous
                      ? `Compared with ${new Date(detail.data.previous.createdAt).toLocaleString()}`
                      : 'First saved version'}
                  </p>
                </div>
                <div
                  className="history-view-controls"
                  hidden={compact}
                  role="group"
                  aria-label="History view"
                >
                  <Button
                    size="xs"
                    variant={mode === 'changes' ? 'secondary' : 'ghost'}
                    aria-pressed={mode === 'changes'}
                    onClick={() => setMode('changes')}
                  >
                    Changes
                  </Button>
                  <Button
                    size="xs"
                    variant={mode === 'document' ? 'secondary' : 'ghost'}
                    aria-pressed={mode === 'document'}
                    onClick={() => setMode('document')}
                  >
                    Document
                  </Button>
                </div>
              </div>
              <div className="history-change-summary">
                <span className="history-added">
                  +{added} {added === 1 ? 'word' : 'words'}
                </span>
                <span className="history-removed">
                  −{removed} {removed === 1 ? 'word' : 'words'}
                </span>
              </div>
              {compact ? (
                <div className="history-compact-preview">
                  {changes
                    .filter((change) => change.added || change.removed)
                    .slice(0, 4)
                    .map((change, index) =>
                      change.added ? (
                        <ins key={index}>
                          {change.value.slice(0, 180)}
                          {change.value.length > 180 && '…'}
                        </ins>
                      ) : (
                        <del key={index}>
                          {change.value.slice(0, 180)}
                          {change.value.length > 180 && '…'}
                        </del>
                      ),
                    )}
                  {!added && !removed && (
                    <p className="pane-hint">No text changes.</p>
                  )}
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => onExpand?.(versionId ?? null)}
                  >
                    View full changes
                  </Button>
                </div>
              ) : (
                <ScrollArea
                  className="history-preview"
                  contentStyle={{ minWidth: 0 }}
                >
                  {mode === 'document' ? (
                    detail.data.markdown ? (
                      <Markdown>{detail.data.markdown}</Markdown>
                    ) : (
                      <p className="pane-hint">This version is empty.</p>
                    )
                  ) : (
                    <>
                      {!added && !removed && (
                        <p className="pane-hint">
                          {detail.data.previous
                            ? 'No Markdown text changes. Formatting or block structure may have changed.'
                            : 'This version is empty.'}
                        </p>
                      )}
                      <div
                        className="history-diff"
                        aria-label="Changes from previous version"
                      >
                        {changes.map((change, index) =>
                          change.added ? (
                            <ins key={index}>{change.value}</ins>
                          ) : change.removed ? (
                            <del key={index}>{change.value}</del>
                          ) : (
                            <span key={index}>{change.value}</span>
                          ),
                        )}
                      </div>
                    </>
                  )}
                </ScrollArea>
              )}
              <div className="history-version-actions">
                <ActionTooltip
                  label="Export this version"
                  description="Download this snapshot as Markdown, bundled with its images when present."
                >
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() =>
                      void action(() => downloadExport(document.id, versionId))
                    }
                  >
                    <Download />
                    Export this version
                  </Button>
                </ActionTooltip>
                {confirmRestore !== detail.data.id && (
                  <ActionTooltip
                    label="Restore this version"
                    description="Review the confirmation before replacing the document content. Your current content is saved first."
                  >
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy || document.archived}
                      onClick={() => setConfirmRestore(detail.data!.id)}
                    >
                      <ArchiveRestore />
                      Restore this version
                    </Button>
                  </ActionTooltip>
                )}
              </div>
              {confirmRestore === detail.data.id && (
                <div className="history-restore-confirmation">
                  <p>
                    Restore this version’s content? Your current content will be
                    saved as a checkpoint first. Notes, metadata, and the title
                    stay unchanged.
                  </p>
                  <div className="dialog-actions">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => setConfirmRestore(null)}
                    >
                      Cancel
                    </Button>
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        void action(async () => {
                          await flush();
                          await api(
                            `/api/documents/${document.id}/restore`,
                            z.unknown(),
                            {
                              method: 'POST',
                              body: {
                                versionId: confirmRestore,
                                generation: document.generation,
                              },
                            },
                          );
                          await client.invalidateQueries();
                          setConfirmRestore(null);
                          onRestored?.();
                        })
                      }
                    >
                      {busy ? 'Restoring…' : 'Restore version'}
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

export function ArchivedDocuments({
  open,
  onClose,
  run,
}: {
  open: boolean;
  onClose: () => void;
  run: (fn: () => Promise<unknown>) => Promise<unknown>;
}) {
  const query = useQuery({
    queryKey: ['archived'],
    queryFn: () =>
      api(
        '/api/archived',
        z.array(
          z.object({
            id: z.string(),
            title: z.string(),
            updatedAt: z.number(),
          }),
        ),
      ),
    enabled: open,
  });
  const [deleting, setDeleting] = useState<{
    id: string;
    title: string;
  } | null>(null);
  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!value) onClose();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Archived documents</DialogTitle>
          </DialogHeader>
          <ScrollArea className="version-list">
            {query.data?.length === 0 && (
              <p className="pane-hint">No archived documents.</p>
            )}
            {query.data?.map((item) => (
              <div key={item.id}>
                <div>
                  <strong>{item.title}</strong>
                  <time>{new Date(item.updatedAt).toLocaleDateString()}</time>
                </div>
                <div className="archive-actions">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      void run(() =>
                        api(`/api/documents/${item.id}/unarchive`, okSchema, {
                          method: 'POST',
                          body: {},
                        }),
                      )
                    }
                  >
                    <ArchiveRestore />
                    Restore
                  </Button>
                  <IconButton
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Delete ${item.title}`}
                    onClick={() => setDeleting(item)}
                  >
                    <Trash2 />
                  </IconButton>
                </div>
              </div>
            ))}
          </ScrollArea>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!deleting}
        onOpenChange={(value) => {
          if (!value) setDeleting(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete permanently?</DialogTitle>
          </DialogHeader>
          <p className="pane-hint">
            “{deleting?.title}”, its versions, conversations and images will be
            deleted. This cannot be undone.
          </p>
          <div className="dialog-actions">
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() =>
                void run(async () => {
                  if (deleting)
                    await api(`/api/documents/${deleting.id}`, okSchema, {
                      method: 'DELETE',
                    });
                  setDeleting(null);
                })
              }
            >
              Delete document
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
