import { ActionTooltip } from '../../components/action-tooltip';
import type { MarginAnnotation } from './annotation-margin';
import { useEditorSelector } from 'platejs/react';
import { useImperativeHandle, type Ref } from 'react';
import type { SelectionCommand } from '../../modules/documents/editor-commands';
export type SelectionActionHandle = {
  run: (command: SelectionCommand) => void;
};
import { AlternativeWording } from './alternative-wording';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ContextMenu } from '@base-ui/react/context-menu';
import type { SlateEditor } from 'platejs';
import { z } from 'zod';
import { api } from '../../lib/api';
import {
  capturePassage,
  applyRefinement,
} from '../../modules/documents/refinement';
import type { RefinementPreview } from '../../modules/documents/refinement-diff';
import { Button } from '../../components/ui/button';
import { Textarea } from '../../components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';

const refinePrompt =
  'Improve clarity and flow while preserving my voice and meaning.';
const grammarPrompt =
  'Correct spelling, grammar, and punctuation only. Preserve my wording, tone, language, and formatting as much as possible.';

export function SelectionActions({
  editor,
  actionRef,
  documentId,
  enabled,
  aiEnabled,
  chatEnabled,
  onLink,
  onError,
  onAddToChat,
  onAddNote,
  onReviewOpen,
  children,
}: {
  editor: SlateEditor;
  actionRef: Ref<SelectionActionHandle>;
  documentId: string;
  enabled: boolean;
  aiEnabled: boolean;
  chatEnabled: boolean;
  onLink: () => void;
  onError: (message: string) => void;
  onAddToChat: (range: NonNullable<SlateEditor['selection']>) => void;
  onReviewOpen: () => void;
  onAddNote: (range: NonNullable<SlateEditor['selection']>) => void;
  children: (
    preview: RefinementPreview | null,
    review: MarginAnnotation | null,
  ) => ReactNode;
}) {
  useEditorSelector((editor) => editor.children, []);
  const passage = useRef<ReturnType<typeof capturePassage>>(null);
  const request = useRef<AbortController | null>(null);
  const [instruction, setInstruction] = useState<string | null>(null);
  const [proposal, setProposal] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState(false);
  const [showAlternatives, setShowAlternatives] = useState(false);
  const close = () => {
    request.current?.abort();
    request.current = null;
    passage.current?.range.unref();
    passage.current = null;
    setInstruction(null);
    setProposal(null);
    setBusy(false);
    setActive(false);
    setShowAlternatives(false);
  };
  useEffect(
    () => () => {
      request.current?.abort();
      passage.current?.range.unref();
    },
    [],
  );
  const generate = async (prompt: string) => {
    const selected = passage.current;
    if (!selected || !prompt.trim()) return;
    onReviewOpen();
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setActive(true);
    setInstruction(null);
    setProposal(null);
    try {
      const result = await api(
        `/api/documents/${documentId}/refine`,
        z.object({ text: z.string().min(1) }),
        {
          method: 'POST',
          body: { text: selected.text, instruction: prompt },
          signal: controller.signal,
        },
      );
      if (request.current === controller) setProposal(result.text);
    } catch (error) {
      if (!controller.signal.aborted)
        onError(
          error instanceof Error
            ? error.message
            : 'Could not refine the passage',
        );
    } finally {
      if (request.current === controller) setBusy(false);
    }
  };
  const beginRewrite = () => {
    setActive(true);
    setInstruction('');
    setProposal(null);
  };
  useImperativeHandle(actionRef, () => ({
    run(command) {
      if (active) {
        onError('Finish or dismiss the current revision first.');
        return;
      }
      close();
      passage.current = capturePassage(editor);
      if (!passage.current) {
        onError('Select some text first.');
        return;
      }
      if (command === 'note') {
        const range = passage.current.range.current;
        if (range) onAddNote(range);
        close();
      } else if (command === 'chat') {
        const range = passage.current.range.current;
        if (range) onAddToChat(range);
        close();
      } else if (command === 'alternatives') {
        setActive(true);
        setShowAlternatives(true);
      } else beginRewrite();
    },
  }));
  const currentRange = passage.current?.range.current;
  const stale =
    !!proposal &&
    (!currentRange ||
      editor.api.string(currentRange) !== passage.current?.text);
  const review: MarginAnnotation | null =
    active && !showAlternatives && instruction === null
      ? {
          id: 'ai-revision',
          range: currentRange ?? null,
          content: (
            <div
              className="annotation-revision"
              role="region"
              aria-label="Review suggested revision"
            >
              <button
                className="annotation-heading"
                onClick={() => {
                  if (currentRange) {
                    editor.tf.select(currentRange);
                    editor.tf.focus();
                  }
                }}
              >
                AI edit
              </button>
              <span role="status">
                {stale
                  ? 'This passage changed. Reject and try again.'
                  : busy
                    ? 'Refining selection…'
                    : proposal === passage.current?.text
                      ? 'No changes needed'
                      : proposal !== null
                        ? 'Review changes in the text'
                        : 'Revision failed'}
              </span>
              <details open>
                <summary>Original text</summary>
                <blockquote>{passage.current?.text}</blockquote>
              </details>
              <Button variant="ghost" size="sm" onClick={close}>
                {busy ? 'Cancel' : 'Reject'}
              </Button>
              {!busy &&
                proposal !== null &&
                proposal !== passage.current?.text && (
                  <Button
                    size="sm"
                    disabled={stale}
                    onClick={() => {
                      if (!passage.current) return;
                      try {
                        applyRefinement(editor, passage.current, proposal);
                        close();
                      } catch (error) {
                        onError(
                          error instanceof Error
                            ? error.message
                            : 'Could not replace the selection',
                        );
                        close();
                      }
                    }}
                  >
                    Accept
                  </Button>
                )}
            </div>
          ),
        }
      : null;
  return (
    <>
      <ContextMenu.Root
        onOpenChange={(open, details) => {
          if (!open) return;
          if (active) {
            details.cancel();
            return;
          }
          passage.current?.range.unref();
          passage.current = enabled ? capturePassage(editor) : null;
          if (!passage.current) details.cancel();
        }}
      >
        <ContextMenu.Trigger
          className="selection-actions-trigger"
          onContextMenuCapture={(event) => {
            if (
              event.shiftKey ||
              !editor.selection ||
              !editor.api.isExpanded()
            ) {
              event.stopPropagation();
            }
          }}
        >
          {children(
            proposal !== null && passage.current
              ? { passage: passage.current, text: proposal }
              : null,
            review,
          )}
        </ContextMenu.Trigger>
        <ContextMenu.Portal>
          <ContextMenu.Positioner className="z-50">
            <ContextMenu.Popup className="selection-menu">
              <ContextMenu.Item
                onClick={() => {
                  const range = passage.current?.range.current;
                  if (range) {
                    editor.tf.select(range);
                    onLink();
                  }
                  close();
                }}
              >
                Insert / edit link…
              </ContextMenu.Item>
              <ContextMenu.Item
                onClick={() => {
                  const range = passage.current?.range.current;
                  if (range) onAddNote(range);
                  close();
                }}
              >
                Add note
              </ContextMenu.Item>
              <ContextMenu.Separator className="selection-menu-separator" />
              <ActionTooltip
                capability="ai"
                label="Add to chat"
                description="Reference this passage in the side chat so AI can discuss or edit the selection."
                side="right"
              >
                <ContextMenu.Item
                  disabled={!chatEnabled}
                  onClick={() => {
                    const range = passage.current?.range.current;
                    if (range) onAddToChat(range);
                    close();
                  }}
                >
                  Add to chat
                </ContextMenu.Item>
              </ActionTooltip>
              <ActionTooltip
                capability="ai"
                label="Alternative wording…"
                description="Generate five distinct ways to express this selection, then choose one to apply."
                side="right"
              >
                <ContextMenu.Item
                  disabled={!aiEnabled}
                  onClick={() => {
                    setActive(true);
                    setShowAlternatives(true);
                  }}
                >
                  Alternative wording…
                </ContextMenu.Item>
              </ActionTooltip>
              <ActionTooltip
                capability="ai"
                label="Rewrite…"
                description="Improve wording, correct grammar, or give your own instructions. Review the changes inline before accepting."
                side="right"
              >
                <ContextMenu.Item disabled={!aiEnabled} onClick={beginRewrite}>
                  Rewrite…
                </ContextMenu.Item>
              </ActionTooltip>
            </ContextMenu.Popup>
          </ContextMenu.Positioner>
        </ContextMenu.Portal>
      </ContextMenu.Root>
      <Dialog
        open={instruction !== null}
        onOpenChange={(open) => {
          if (!open && instruction !== null) close();
        }}
      >
        <DialogContent className="refinement-dialog">
          <DialogHeader>
            <DialogTitle>Rewrite selection</DialogTitle>
          </DialogHeader>
          <div className="rewrite-quick-actions">
            <ActionTooltip
              label="Improve wording"
              description="Improve clarity and flow while preserving your voice and meaning."
            >
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => void generate(refinePrompt)}
              >
                Improve wording
              </Button>
            </ActionTooltip>
            <ActionTooltip
              capability="ai"
              label="Correct grammar"
              description="Fix spelling, grammar, and punctuation while preserving your wording."
            >
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => void generate(grammarPrompt)}
              >
                Correct grammar
              </Button>
            </ActionTooltip>
          </div>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (instruction !== null) void generate(instruction);
            }}
          >
            <label htmlFor="rewrite-instruction">Custom instructions</label>
            <Textarea
              id="rewrite-instruction"
              aria-label="Rewrite instructions"
              placeholder="How should this passage change?"
              value={instruction ?? ''}
              maxLength={2000}
              onChange={(event) => {
                setInstruction(event.target.value);
                setProposal(null);
              }}
              disabled={busy}
              autoFocus
              rows={3}
            />
            <Button
              type="submit"
              size="sm"
              variant="secondary"
              disabled={busy || !instruction?.trim()}
            >
              Rewrite selection
            </Button>
          </form>
        </DialogContent>
      </Dialog>
      {showAlternatives && passage.current && (
        <AlternativeWording
          editor={editor}
          documentId={documentId}
          passage={passage.current}
          onClose={close}
          onError={onError}
        />
      )}
    </>
  );
}
