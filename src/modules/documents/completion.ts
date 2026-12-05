import { CopilotPlugin } from '@platejs/ai/react';
import { NodeApi, type SlateEditor } from 'platejs';

export function completionContext(editor: SlateEditor) {
  const selection = editor.selection;
  if (!selection) return { prefix: '', suffix: '' };
  const text = (range: NonNullable<SlateEditor['selection']>) =>
    editor.api
      .fragment(range)
      .map((node) => NodeApi.string(node))
      .join('\n');
  return {
    prefix: text({ anchor: editor.api.start([])!, focus: selection.focus }),
    suffix: text({ anchor: selection.focus, focus: editor.api.end([])! }),
  };
}

export function completionPrompt(editor: SlateEditor) {
  return completionContext(editor).prefix.slice(-1600);
}

type CachedCompletion = ReturnType<typeof completionContext> & {
  text: string;
  createdAt: number;
};

function remainingCompletion(
  entry: CachedCompletion,
  context: ReturnType<typeof completionContext>,
) {
  if (
    entry.suffix !== context.suffix ||
    !context.prefix.startsWith(entry.prefix)
  )
    return null;
  const typed = context.prefix.slice(entry.prefix.length);
  return entry.text.startsWith(typed) ? entry.text.slice(typed.length) : null;
}

export function writingCopilot({
  endpoint,
  enabled,
  onError,
}: {
  endpoint: string;
  enabled: () => boolean;
  onError: (message: string) => void;
}) {
  return CopilotPlugin.configure(({ editor }) => ({
    options: {
      debounceDelay: 250,
      autoTriggerQuery: () =>
        enabled() && !editor.getOptions(CopilotPlugin).suggestionText,
      triggerQuery: () => {
        const block = editor.api.block();
        return (
          enabled() &&
          !!editor.selection &&
          !editor.api.isExpanded() &&
          !!block &&
          editor.api.isEnd(editor.selection.focus, block[1])
        );
      },
      getPrompt: ({ editor }) => completionPrompt(editor),
      renderGhostText: null,
    },
    shortcuts: {
      accept: { keys: 'tab' },
      acceptNextWord: { keys: 'mod+right' },
      reject: { keys: 'escape' },
      triggerSuggestion: { keys: 'ctrl+space' },
    },
  })).extendApi(({ api, editor, getOptions, setOptions }) => {
    const cache: CachedCompletion[] = [];
    let active: AbortController | null = null;
    const stop = () => {
      active?.abort();
      active = null;
      setOptions({ abortController: null, isLoading: false });
    };
    const triggerSuggestion = Object.assign(
      async () => {
        stop();
        if (!getOptions().triggerQuery?.({ editor })) return false;
        const context = completionContext(editor);
        if (!context.prefix.trim()) return false;
        const block = editor.api.block();
        if (!block) return false;
        const blockId = String(block[0].id);
        const controller = new AbortController();
        active = controller;
        setOptions({ abortController: controller, error: null });
        const publish = (entry: CachedCompletion) => {
          if (
            controller.signal.aborted ||
            !enabled() ||
            !editor.selection ||
            editor.api.isExpanded()
          )
            return;
          const currentBlock = editor.api.block();
          if (
            !currentBlock ||
            String(currentBlock[0].id) !== blockId ||
            !editor.api.isEnd(editor.selection.focus, currentBlock[1])
          )
            return;
          const remaining = remainingCompletion(
            entry,
            completionContext(editor),
          );
          if (remaining !== null)
            api.copilot.setBlockSuggestion({
              id: blockId,
              text: remaining,
            });
        };
        try {
          for (const entry of [...cache].reverse()) {
            if (
              Date.now() - entry.createdAt < 60000 &&
              remainingCompletion(entry, context)
            ) {
              publish(entry);
              return;
            }
          }
          await new Promise<void>((resolve) => {
            const finish = () => {
              clearTimeout(timer);
              controller.signal.removeEventListener('abort', finish);
              resolve();
            };
            const timer = setTimeout(finish, 250);
            controller.signal.addEventListener('abort', finish, { once: true });
          });
          if (controller.signal.aborted) return;
          setOptions({ isLoading: true });
          const response = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              prompt: context.prefix.slice(-1600),
              suffix: context.suffix.slice(0, 500),
            }),
            signal: controller.signal,
          });
          if (
            !response.ok ||
            !response.body ||
            !response.headers.get('content-type')?.startsWith('text/plain')
          )
            throw new Error(
              response.ok
                ? 'Autocomplete returned an unexpected response.'
                : `Autocomplete is unavailable (HTTP ${response.status}).`,
            );
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let raw = '';
          const entry: CachedCompletion = {
            ...context,
            text: '',
            createdAt: Date.now(),
          };
          try {
            while (!controller.signal.aborted) {
              const chunk = await reader.read();
              raw += decoder.decode(chunk.value, { stream: !chunk.done });
              const clean = raw.trimStart();
              const separator =
                !/\s$/.test(context.prefix) &&
                clean &&
                !/^[.,!?;:)/\]}]/.test(clean)
                  ? ' '
                  : '';
              entry.text = separator + clean;
              publish(entry);
              if (chunk.done) break;
            }
            if (!controller.signal.aborted && entry.text) {
              cache.push(entry);
              if (cache.length > 10) cache.shift();
            }
          } finally {
            await reader.cancel().catch(() => {});
            reader.releaseLock();
          }
        } catch (error) {
          if (!controller.signal.aborted) {
            const message =
              error instanceof Error ? error.message : 'Autocomplete failed';
            setOptions({ error: new Error(message) });
            onError(message);
          }
        } finally {
          if (active === controller) {
            active = null;
            setOptions({ abortController: null, isLoading: false });
          }
        }
      },
      { cancel: stop },
    );
    return {
      triggerSuggestion,
      stop,
      reject: () => {
        stop();
        setOptions({
          completion: null,
          suggestionNodeId: null,
          suggestionText: null,
        });
      },
    };
  });
}
