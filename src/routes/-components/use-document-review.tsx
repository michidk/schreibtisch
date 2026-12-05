import { useEffect, useRef, useState } from 'react';
import type { SlateEditor } from 'platejs';
import { api } from '../../lib/api';
import {
  captureReview,
  attachReview,
  reviewInputSchema,
  reviewResultSchema,
  type ReviewSuggestion,
  type reviewModeSchema,
} from '../../modules/documents/document-review';
import type { z } from 'zod';
import { applyRefinement } from '../../modules/documents/refinement';
import { Button } from '../../components/ui/button';
import type { MarginAnnotation } from './annotation-margin';

export function useDocumentReview(
  editor: SlateEditor,
  documentId: string,
  onError: (message: string) => void,
  onOpen: () => void,
) {
  const [, update] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [suggestions, setSuggestions] = useState<ReviewSuggestion[]>([]);
  const current = useRef(suggestions);
  current.current = suggestions;
  const request = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      request.current?.abort();
      current.current.forEach((item) => item.passage.range.unref());
    },
    [],
  );
  const dismiss = (id: string) => {
    current.current.find((item) => item.id === id)?.passage.range.unref();
    setSuggestions((items) => items.filter((item) => item.id !== id));
  };
  const clear = () => {
    request.current?.abort();
    request.current = null;
    current.current.forEach((item) => item.passage.range.unref());
    setSuggestions([]);
    setBusy(false);
    setMessage('');
  };
  const start = async (mode: z.infer<typeof reviewModeSchema>) => {
    if (busy || current.current.length) return;
    const controller = new AbortController();
    request.current = controller;
    const captured = captureReview(editor);
    try {
      const input = reviewInputSchema.parse({
        mode,
        segments: captured.map(({ id, text }) => ({ id, text })),
      });
      setBusy(true);
      setMessage('Reviewing document…');
      const result = await api(
        `/api/documents/${documentId}/review`,
        reviewResultSchema,
        { method: 'POST', body: input, signal: controller.signal },
      );
      if (request.current !== controller || controller.signal.aborted) return;
      const attached = attachReview(editor, captured, result);
      setSuggestions(attached);
      setMessage(
        attached.length
          ? ''
          : result.suggestions.length
            ? 'Suggestions no longer match the text. Run the review again.'
            : 'No changes suggested.',
      );
      if (attached.length) onOpen();
    } catch (error) {
      if (!controller.signal.aborted) {
        setMessage('');
        onError(
          error instanceof Error ? error.message : 'Could not review document',
        );
      }
    } finally {
      captured.forEach((item) => item.range.unref());
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  };
  const accept = (id: string) => {
    const item = current.current.find((suggestion) => suggestion.id === id);
    if (!item) return;
    try {
      applyRefinement(editor, item.passage, item.replacement);
      dismiss(id);
    } catch (error) {
      onError(
        error instanceof Error ? error.message : 'Could not apply suggestion',
      );
    }
  };
  const annotations: MarginAnnotation[] = suggestions.map((item) => {
    const range = item.passage.range.current;
    const stale = !range || editor.api.string(range) !== item.original;
    return {
      id: item.id,
      range,
      content: (
        <div className="document-review-suggestion">
          <span className="annotation-heading">Suggested edit</span>
          <p>{item.reason}</p>
          <div className="review-change">
            <del>{item.original}</del>
            {item.replacement && <ins>{item.replacement}</ins>}
          </div>
          {stale && (
            <p className="field-conflict">
              This passage changed. Decline this suggestion and run the review
              again.
            </p>
          )}
          <div className="annotation-actions">
            <Button size="xs" variant="ghost" onClick={() => dismiss(item.id)}>
              Discard
            </Button>
            <Button size="xs" disabled={stale} onClick={() => accept(item.id)}>
              Accept
            </Button>
          </div>
        </div>
      ),
    };
  });
  return {
    busy,
    message,
    suggestions,
    annotations,
    accept,
    discard: dismiss,
    start,
    clear,
    changed: () => {
      if (current.current.length) update((value) => value + 1);
    },
  };
}
