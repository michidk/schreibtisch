import { useEffect, useState } from 'react';
import type { SlateEditor } from 'platejs';
import { api } from '../../lib/api';
import {
  alternativeDirections,
  alternativesSchema,
} from '../../modules/documents/alternatives';
import {
  applyRefinement,
  capturePassage,
} from '../../modules/documents/refinement';
import { AlternativesDialog } from '../../components/alternatives-dialog';

type Result = ReturnType<typeof alternativesSchema.parse>;
export function AlternativeWording({
  editor,
  documentId,
  passage,
  onClose,
  onError,
}: {
  editor: SlateEditor;
  documentId: string;
  passage: NonNullable<ReturnType<typeof capturePassage>>;
  onClose: () => void;
  onError: (message: string) => void;
}) {
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setResult(null);
    setError('');
    void api(`/api/documents/${documentId}/alternatives`, alternativesSchema, {
      method: 'POST',
      body: { text: passage.text },
      signal: controller.signal,
    })
      .then((value) => {
        if (!controller.signal.aborted) setResult(value);
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setError(
            error instanceof Error
              ? error.message
              : 'Could not generate alternatives.',
          );
      });
    return () => controller.abort();
  }, [documentId, passage, attempt]);
  return (
    <AlternativesDialog
      title="Alternative wording"
      original={passage.text}
      loadingMessage="Writing five alternatives…"
      options={
        result
          ? Object.entries(result.alternatives).map(([id, text]) => ({
              id,
              text,
              label:
                Object.entries(alternativeDirections).find(
                  ([key]) => key === id,
                )?.[1] ?? id,
            }))
          : []
      }
      error={error}
      onRegenerate={() => setAttempt((value) => value + 1)}
      onClose={onClose}
      onApply={(text) => {
        try {
          applyRefinement(editor, passage, text);
        } catch (error) {
          onError(
            error instanceof Error
              ? error.message
              : 'Could not replace the selection',
          );
        }
        onClose();
      }}
    />
  );
}
