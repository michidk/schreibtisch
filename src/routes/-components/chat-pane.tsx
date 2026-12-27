import { ConversationPicker } from '../../components/conversation-picker';
import { ChatAvailability } from '../../platform/notice';
import { Textarea } from '../../components/ui/textarea';
import { TextDictation } from '../../components/text-dictation';
import { IconButton } from '../../components/icon-button';
import { ActionTooltip } from '../../components/action-tooltip';
import { ScrollArea } from '../../components/ui/scroll-area';
import { ContextSkeleton } from '../../components/writing-skeleton';
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { Plus, X, Square, ArrowUp, ArrowDown, Pencil } from 'lucide-react';
import {
  api,
  chatSchema,
  conversationSchema,
  okSchema,
  type Document,
} from '../../lib/api';
import {
  decodeChatMessage,
  type ChatPassage,
} from '../../modules/documents/chat-passage';
import {
  proposedChangesSchema,
  type Proposal,
} from '../../modules/documents/document-review';
import { Markdown } from '../../components/markdown';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import type { ChatEditorContext } from '../../modules/documents/chat-context';
import {
  createTextHighlightReceiver,
  readTextHighlight,
  type TextHighlight,
} from '../../modules/documents/text-highlight';
import { TextHighlightCard } from './text-highlight-card';

const toolResultSchema = z.object({ name: z.string().trim().min(1) });
const proposalSchema = z.object({
  name: z.literal('proposeChanges'),
  result: proposedChangesSchema,
});

function proposedChanges(content: string) {
  try {
    return proposalSchema.parse(JSON.parse(content)).result;
  } catch {
    return null;
  }
}

function ToolResult({
  content,
  onProposeChanges,
  onHighlightText,
}: {
  content: string;
  onProposeChanges: (proposal: Proposal) => void;
  onHighlightText: (highlight: TextHighlight) => void;
}) {
  let name: string | null = null;
  try {
    const parsed = toolResultSchema.safeParse(JSON.parse(content));
    if (parsed.success) name = parsed.data.name;
  } catch {}
  const highlight = readTextHighlight(content);
  if (highlight)
    return (
      <TextHighlightCard highlight={highlight} onReveal={onHighlightText} />
    );
  const proposal = proposedChanges(content);
  if (proposal)
    return (
      <div className="proposed-changes-card">
        <span>
          {proposal.changes.length === 1
            ? 'Proposed 1 change'
            : `Proposed ${proposal.changes.length} changes`}
        </span>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => onProposeChanges(proposal)}
        >
          {proposal.scope === 'document'
            ? 'Show in document'
            : 'Review changes'}
        </Button>
      </div>
    );
  return (
    <details>
      <summary className="cursor-pointer">
        <span className="inline-flex max-w-full flex-wrap items-center gap-2 align-middle">
          <span>Tool result</span>
          {name && (
            <span
              data-slot="badge"
              className="inline-flex max-w-full rounded-md border border-border bg-muted px-1.5 py-0.5 font-mono text-[11px] leading-tight break-all text-foreground"
            >
              {name}
            </span>
          )}
        </span>
      </summary>
      <pre>{content}</pre>
    </details>
  );
}

export function Chat({
  document,
  passages,
  setPassages,
  aiAvailable,
  flush,
  getEditorContext,
  onError,
  invalidate,
  onProposeChanges,
  onHighlightText,
}: {
  document: Document;
  passages: ChatPassage[];
  setPassages: (passages: ChatPassage[]) => void;
  aiAvailable: boolean;
  flush: () => Promise<void>;
  getEditorContext: () => ChatEditorContext | undefined;
  onError: (message: string) => void;
  invalidate: () => void;
  onProposeChanges: (proposal: Proposal) => void;
  onHighlightText: (highlight: TextHighlight) => void;
}) {
  const activeKey = `schreibtisch.chat-active:${document.id}`;
  const draftKey = (id: string | null) =>
    `schreibtisch.chat-draft:${document.id}:${id ?? 'new'}`;
  const readDraft = (id: string | null) => {
    try {
      return localStorage.getItem(draftKey(id)) ?? '';
    } catch {
      return '';
    }
  };
  const [conversation, setConversation] = useState<string | null>(() => {
    try {
      const saved = localStorage.getItem(activeKey);
      if (document.conversations.some((item) => item.id === saved))
        return saved;
    } catch {}
    return document.conversations[0]?.id ?? null;
  });
  const [text, setText] = useState(() => readDraft(conversation));
  const [sending, setSending] = useState(false);
  const [queuePending, setQueuePending] = useState(false);
  const [creating, setCreating] = useState(false);
  const client = useQueryClient();
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    title: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [deletedIds, setDeletedIds] = useState<string[]>([]);
  const availableConversations = document.conversations.filter(
    (item) => !deletedIds.includes(item.id),
  );
  const [renaming, setRenaming] = useState<{
    id: string;
    title: string;
  } | null>(null);
  const [savingTitle, setSavingTitle] = useState(false);
  const [titleError, setTitleError] = useState('');
  const following = useRef(true);
  const [highlightReceiver] = useState(createTextHighlightReceiver);
  const revealHighlight = useRef(onHighlightText);
  revealHighlight.current = onHighlightText;
  const changeText = (value: string) => {
    setText(value);
    try {
      localStorage.setItem(draftKey(conversation), value);
    } catch {}
  };
  const selectConversation = (id: string | null) => {
    highlightReceiver.reset();
    setConversation(id);
    setText(readDraft(id));
    following.current = true;
    try {
      if (id) localStorage.setItem(activeKey, id);
      else localStorage.removeItem(activeKey);
    } catch {}
  };
  const bottom = useRef<HTMLDivElement>(null);
  const conversationTrigger = useRef<HTMLButtonElement>(null);
  const deleteCancel = useRef<HTMLButtonElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const lastPassageId = passages.at(-1)?.id;
  useEffect(() => {
    if (lastPassageId) composer.current?.focus();
  }, [lastPassageId]);
  const query = useQuery({
    queryKey: ['chat', conversation],
    queryFn: () => api(`/api/conversations/${conversation}`, chatSchema),
    enabled: !!conversation,
  });
  useEffect(() => {
    if (!query.data) return;
    const highlight = highlightReceiver.receive(
      conversation,
      query.data.messages,
    );
    if (highlight) revealHighlight.current(highlight);
  }, [conversation, highlightReceiver, query.data]);
  // Open a proposal the agent makes while this chat is on screen; older ones stay behind their button.
  const lastProposal = useRef<{ conversation: string | null; id?: string }>({
    conversation: null,
  });
  const proposeChanges = useRef(onProposeChanges);
  proposeChanges.current = onProposeChanges;
  useEffect(() => {
    if (!query.data) return;
    const latest = query.data.messages
      .filter((m) => m.role === 'tool' && proposedChanges(m.content))
      .pop();
    const previous = lastProposal.current;
    lastProposal.current = { conversation, id: latest?.id };
    const changes = latest && proposedChanges(latest.content);
    if (
      changes &&
      previous.conversation === conversation &&
      previous.id !== latest.id
    )
      proposeChanges.current(changes);
  }, [query.data, conversation]);
  const create = async (preserveText = false) => {
    const c = await api(
      `/api/documents/${document.id}/conversations`,
      conversationSchema,
      { method: 'POST', body: {} },
    );
    selectConversation(c.id);
    if (preserveText) {
      setText(text);
      try {
        localStorage.setItem(draftKey(c.id), text);
      } catch {}
    }
    invalidate();
    return c.id;
  };
  const active = query.data?.runs.filter((r) => r.status === 'running') ?? [];
  const queued =
    query.data?.runs.filter((run) => run.status === 'queued') ?? [];
  const updateQueue = async (
    id: string,
    action: 'up' | 'down' | 'steer' | 'cancel',
  ) => {
    if (queuePending) return;
    setQueuePending(true);
    try {
      await api(`/api/runs/${id}`, okSchema, {
        method: 'PATCH',
        body: { action },
      });
      invalidate();
      await query.refetch();
    } catch (error) {
      onError(
        error instanceof Error
          ? error.message
          : 'Could not update queued message',
      );
      await query.refetch();
    } finally {
      setQueuePending(false);
    }
  };
  useEffect(() => {
    if (following.current) bottom.current?.scrollIntoView({ block: 'end' });
  }, [
    conversation,
    query.data?.messages.length,
    query.data?.runs.map((run) => `${run.id}:${run.status}`).join(','),
    query.data?.runs.map((r) => r.output).join(''),
  ]);
  const submit = async () => {
    if (!aiAvailable || sending || creating || deleting || !text.trim()) return;
    setSending(true);
    try {
      const editorContext = getEditorContext();
      await flush();
      const id = conversation ?? (await create(true));
      following.current = true;
      highlightReceiver.arm(id);
      await api(`/api/conversations/${id}`, z.object({ id: z.string() }), {
        method: 'POST',
        body: { message: text, passages, editorContext },
      });
      setText('');
      try {
        localStorage.removeItem(draftKey(conversation));
        localStorage.removeItem(draftKey(id));
      } catch {}
      setPassages([]);
      invalidate();
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Request failed');
    } finally {
      setSending(false);
    }
  };
  return (
    <div className="chat-pane">
      <div className="chat-top">
        <ConversationPicker
          triggerRef={conversationTrigger}
          value={conversation}
          disabled={sending || creating || deleting}
          onSelect={selectConversation}
          conversations={availableConversations}
          onDelete={(target) => {
            setDeleteError('');
            setDeleteTarget(target);
          }}
        />
        <IconButton
          variant="ghost"
          size="icon-sm"
          aria-label="Rename conversation"
          description="Set your own chat title. Automatic naming will keep your chosen name."
          disabled={!conversation || deleting}
          onClick={() => {
            if (!conversation) return;
            const current =
              query.data?.conversation ??
              document.conversations.find((item) => item.id === conversation);
            setTitleError('');
            setRenaming({ id: conversation, title: current?.title ?? '' });
          }}
        >
          <Pencil />
        </IconButton>
        <IconButton
          variant="ghost"
          size="icon-sm"
          aria-label="New conversation"
          description="Start a separate chat for this document. Existing conversations keep their history."
          disabled={!aiAvailable || creating || sending || deleting}
          onClick={async () => {
            setCreating(true);
            try {
              await create();
              composer.current?.focus();
            } catch (error) {
              onError(
                error instanceof Error
                  ? error.message
                  : 'Could not create conversation',
              );
            } finally {
              setCreating(false);
            }
          }}
        >
          <Plus />
        </IconButton>
      </div>
      <Dialog
        open={!!renaming}
        onOpenChange={(open) => {
          if (!open && !savingTitle) setRenaming(null);
        }}
      >
        <DialogContent showCloseButton={!savingTitle}>
          <DialogHeader>
            <DialogTitle>Rename conversation</DialogTitle>
            <DialogDescription>
              Choose a title to find this chat later. Your title replaces its
              automatic name.
            </DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={async (event) => {
              event.preventDefault();
              if (!renaming || savingTitle || !renaming.title.trim()) return;
              setSavingTitle(true);
              setTitleError('');
              try {
                await api(
                  `/api/conversations/${renaming.id}`,
                  conversationSchema,
                  {
                    method: 'PATCH',
                    body: { title: renaming.title },
                  },
                );
                invalidate();
                setRenaming(null);
              } catch (error) {
                setTitleError(
                  error instanceof Error
                    ? error.message
                    : 'Could not rename conversation',
                );
              } finally {
                setSavingTitle(false);
              }
            }}
          >
            <label className="grid gap-2">
              Title
              <Input
                value={renaming?.title ?? ''}
                maxLength={120}
                required
                disabled={savingTitle}
                onChange={(event) =>
                  setRenaming(
                    (current) =>
                      current && { ...current, title: event.target.value },
                  )
                }
              />
            </label>
            {titleError && <p role="alert">{titleError}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={savingTitle}
                onClick={() => setRenaming(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={savingTitle || !renaming?.title.trim()}
              >
                {savingTitle ? 'Saving…' : 'Save title'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
      >
        <DialogContent
          showCloseButton={!deleting}
          initialFocus={deleteCancel}
          finalFocus={conversationTrigger}
        >
          <DialogHeader>
            <DialogTitle>Delete conversation?</DialogTitle>
            <DialogDescription className="break-words [overflow-wrap:anywhere]">
              “{deleteTarget?.title}” and its message history will be
              permanently deleted. Running replies will stop and queued messages
              will be cancelled. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          {deleteError && <p role="alert">{deleteError}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="outline"
              ref={deleteCancel}
              disabled={deleting}
              onClick={() => setDeleteTarget(null)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={deleting}
              onClick={async () => {
                if (!deleteTarget || deleting) return;
                const target = deleteTarget;
                setDeleting(true);
                setDeleteError('');
                try {
                  await api(`/api/conversations/${target.id}`, okSchema, {
                    method: 'DELETE',
                  });
                  setDeletedIds((ids) => [...ids, target.id]);
                  if (conversation === target.id)
                    selectConversation(
                      availableConversations.find(
                        (item) => item.id !== target.id,
                      )?.id ?? null,
                    );
                  try {
                    localStorage.removeItem(draftKey(target.id));
                  } catch {}
                  client.removeQueries({
                    queryKey: ['chat', target.id],
                    exact: true,
                  });
                  setDeleteTarget(null);
                  invalidate();
                } catch (error) {
                  setDeleteError(
                    error instanceof Error
                      ? error.message
                      : 'Could not delete conversation',
                  );
                } finally {
                  setDeleting(false);
                }
              }}
            >
              {deleting ? 'Deleting…' : 'Delete conversation'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <ScrollArea
        className="chat-messages"
        onScrollCapture={(event) => {
          const viewport = event.target;
          if (
            viewport instanceof HTMLElement &&
            viewport.dataset.slot === 'scroll-area-viewport'
          )
            following.current =
              viewport.scrollHeight -
                viewport.scrollTop -
                viewport.clientHeight <
              80;
        }}
        aria-live="polite"
        aria-busy={!!conversation && query.isPending}
      >
        {conversation && query.isPending && <ContextSkeleton />}
        {query.error && (
          <p role="alert" className="field-conflict">
            Could not load this conversation.{' '}
            <Button
              size="xs"
              variant="ghost"
              onClick={() => void query.refetch()}
            >
              Retry
            </Button>
          </p>
        )}
        {query.data?.messages.map((m) => (
          <div key={m.id} className={`message message-${m.role}`}>
            {m.role === 'tool' ? (
              <ToolResult
                content={m.content}
                onProposeChanges={onProposeChanges}
                onHighlightText={onHighlightText}
              />
            ) : (
              <>
                <span className="message-author">
                  {m.role === 'user' ? 'You' : 'Schreibtisch'}
                </span>
                {m.role === 'user' &&
                  decodeChatMessage(m.content).passages.map((passage) => (
                    <blockquote className="chat-passage" key={passage.id}>
                      {passage.text}
                    </blockquote>
                  ))}
                <Markdown>
                  {m.role === 'user'
                    ? decodeChatMessage(m.content).message
                    : m.content}
                </Markdown>
              </>
            )}
          </div>
        ))}
        {query.data?.runs
          .filter((r) => r.status !== 'completed' && r.status !== 'queued')
          .map((r) => (
            <div className="message message-run" key={r.id}>
              {r.status === 'running' && (
                <>
                  <span className="message-author">
                    Schreibtisch <span className="running-dot" />
                  </span>
                  <Markdown>{r.output || 'Working…'}</Markdown>
                </>
              )}
              {['failed', 'interrupted', 'cancelled'].includes(r.status) && (
                <>
                  {r.error !== 'Interrupted by a steering message' && (
                    <Markdown>{r.output}</Markdown>
                  )}
                  <p className="run-status">
                    {r.status}
                    {r.error ? ` · ${r.error}` : ''}
                  </p>
                </>
              )}
            </div>
          ))}
        {queued.length > 0 && (
          <section aria-label="Queued messages" className="chat-queue">
            <h3 className="text-sm font-medium">
              Queued messages ({queued.length})
            </h3>
            <p className="text-xs text-muted-foreground">
              Messages run in this order after the current reply. Send as steer
              interrupts that reply and sends the selected message next.
            </p>
            <ol className="flex min-w-0 flex-col gap-3">
              {queued.map((run, index) => {
                const decoded = decodeChatMessage(run.input);
                return (
                  <li key={run.id} className="chat-queue-item">
                    <span className="message-author">Queued · {index + 1}</span>
                    {decoded.passages.map((passage) => (
                      <blockquote className="chat-passage" key={passage.id}>
                        {passage.text}
                      </blockquote>
                    ))}
                    <div className="chat-queue-preview">
                      <Markdown>{decoded.message}</Markdown>
                    </div>
                    <div className="flex min-w-0 flex-wrap items-center gap-1">
                      <ActionTooltip
                        label="Send as steer"
                        description="Interrupt the current reply and send this message next. Other queued messages keep their order."
                      >
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={queuePending}
                          onClick={() => void updateQueue(run.id, 'steer')}
                        >
                          Send as steer
                        </Button>
                      </ActionTooltip>
                      <IconButton
                        aria-label={`Move queued message ${index + 1} up`}
                        description="Send this message before the previous queued message."
                        disabled={queuePending || index === 0}
                        onClick={() => void updateQueue(run.id, 'up')}
                      >
                        <ArrowUp />
                      </IconButton>
                      <IconButton
                        aria-label={`Move queued message ${index + 1} down`}
                        description="Send this message after the next queued message."
                        disabled={queuePending || index === queued.length - 1}
                        onClick={() => void updateQueue(run.id, 'down')}
                      >
                        <ArrowDown />
                      </IconButton>
                      <IconButton
                        aria-label={`Cancel queued message ${index + 1}`}
                        description="Remove this message from the queue without sending it."
                        disabled={queuePending}
                        onClick={() => void updateQueue(run.id, 'cancel')}
                      >
                        <X />
                      </IconButton>
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        )}
        <div ref={bottom} />
      </ScrollArea>
      <div className="chat-composer-wrap">
        <div className="chat-composer">
          {passages.map((passage) => (
            <div className="chat-passage" key={passage.id}>
              <span>Selected passage</span>
              <IconButton
                size="icon-xs"
                variant="ghost"
                aria-label="Remove referenced passage"
                onClick={() =>
                  setPassages(passages.filter((p) => p.id !== passage.id))
                }
              >
                <X />
              </IconButton>
              <blockquote>{passage.text}</blockquote>
            </div>
          ))}
          <Textarea
            spellCheck={false}
            ref={composer}
            aria-label="Chat message"
            maxLength={50000}
            placeholder="Write a message…"
            value={text}
            disabled={!aiAvailable || sending || creating}
            onChange={(e) => changeText(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === 'Enter' &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                void submit();
              }
            }}
          />
          <div className="composer-actions">
            <TextDictation
              documentId={document.id}
              target="chat"
              maxLength={50000}
              input={composer}
              value={text}
              onChange={changeText}
              disabled={!aiAvailable || sending || creating}
            />
            <span className="composer-status" role="status">
              {active.length ? `${active.length} running` : ''}
            </span>
            {active.map((r) => (
              <IconButton
                variant="ghost"
                size="icon-xs"
                key={r.id}
                aria-label="Stop run"
                onClick={() =>
                  void api(`/api/runs/${r.id}`, okSchema, {
                    method: 'DELETE',
                  })
                    .then(invalidate)
                    .catch((error) =>
                      onError(
                        error instanceof Error
                          ? error.message
                          : 'Could not stop run',
                      ),
                    )
                }
              >
                <Square />
              </IconButton>
            ))}
            <IconButton
              capability="ai"
              size="icon-sm"
              aria-label="Send message"
              variant="secondary"
              disabled={!aiAvailable || !text.trim() || sending || creating}
              onClick={() => void submit()}
            >
              <ArrowUp />
            </IconButton>
          </div>
        </div>
        {!aiAvailable && <ChatAvailability />}
      </div>
    </div>
  );
}
