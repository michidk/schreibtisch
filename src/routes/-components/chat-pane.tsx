import { SelectField } from '../../components/select-field';
import { ChatAvailability } from '../../platform/notice';
import { Textarea } from '../../components/ui/textarea';
import { TextDictation } from '../../components/text-dictation';
import { IconButton } from '../../components/icon-button';
import { ScrollArea } from '../../components/ui/scroll-area';
import { ContextSkeleton } from '../../components/writing-skeleton';
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { Plus, X, Square, ArrowUp } from 'lucide-react';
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
import { Markdown } from '../../components/markdown';
import { Button } from '../../components/ui/button';

const toolResultSchema = z.object({ name: z.string().trim().min(1) });

function ToolResult({ content }: { content: string }) {
  let name: string | null = null;
  try {
    const parsed = toolResultSchema.safeParse(JSON.parse(content));
    if (parsed.success) name = parsed.data.name;
  } catch {}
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
  onError,
  invalidate,
}: {
  document: Document;
  passages: ChatPassage[];
  setPassages: (passages: ChatPassage[]) => void;
  aiAvailable: boolean;
  flush: () => Promise<void>;
  onError: (message: string) => void;
  invalidate: () => void;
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
  const [creating, setCreating] = useState(false);
  const following = useRef(true);
  const changeText = (value: string) => {
    setText(value);
    try {
      localStorage.setItem(draftKey(conversation), value);
    } catch {}
  };
  const selectConversation = (id: string) => {
    setConversation(id);
    setText(readDraft(id));
    following.current = true;
    try {
      localStorage.setItem(activeKey, id);
    } catch {}
  };
  const bottom = useRef<HTMLDivElement>(null);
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
  const active =
    query.data?.runs.filter(
      (r) => r.status === 'running' || r.status === 'queued',
    ) ?? [];
  useEffect(() => {
    if (following.current) bottom.current?.scrollIntoView({ block: 'end' });
  }, [
    conversation,
    query.data?.messages.length,
    query.data?.runs.map((r) => r.output).join(''),
  ]);
  const submit = async () => {
    if (!aiAvailable || sending || creating || !text.trim()) return;
    setSending(true);
    try {
      await flush();
      const id = conversation ?? (await create(true));
      following.current = true;
      await api(`/api/conversations/${id}`, z.object({ id: z.string() }), {
        method: 'POST',
        body: { message: text, passages },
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
        <SelectField
          aria-label="Conversation"
          className="flex-1"
          value={conversation ?? ''}
          disabled={
            sending ||
            creating ||
            (!aiAvailable && document.conversations.length === 0)
          }
          onValueChange={selectConversation}
          options={[
            ...(!conversation ||
            !document.conversations.some((item) => item.id === conversation)
              ? [{ value: conversation ?? '', label: 'New conversation' }]
              : []),
            ...document.conversations.map((item) => ({
              value: item.id,
              label: item.title,
            })),
          ]}
        />
        <IconButton
          variant="ghost"
          size="icon-sm"
          aria-label="New conversation"
          description="Start a separate chat for this document. Existing conversations keep their history."
          disabled={!aiAvailable || creating || sending}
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
              <ToolResult content={m.content} />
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
          .filter((r) => r.status !== 'completed')
          .map((r) => (
            <div className="message message-run" key={r.id}>
              {r.status === 'queued' && <p>Queued</p>}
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
                  <Markdown>{r.output}</Markdown>
                  <p className="run-status">
                    {r.status}
                    {r.error ? ` · ${r.error}` : ''}
                  </p>
                </>
              )}
            </div>
          ))}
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
