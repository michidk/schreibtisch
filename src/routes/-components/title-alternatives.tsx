import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, documentSchema } from '../../lib/api';
import {
  titleDirections,
  titleProposalSchema,
} from '../../modules/documents/title-alternatives';
import { AlternativesDialog } from '../../components/alternatives-dialog';

type Proposal = ReturnType<typeof titleProposalSchema.parse>;
export function TitleAlternatives({
  documentId,
  currentTitle,
  flush,
  onClose,
}: {
  documentId: string;
  currentTitle: string;
  flush: () => Promise<void>;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const flushRef = useRef(flush);
  flushRef.current = flush;
  const [result, setResult] = useState<Proposal | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [applying, setApplying] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    setResult(null);
    void (async () => {
      await flushRef.current();
      if (controller.signal.aborted) return;
      const value = await api(
        `/api/documents/${documentId}/title-alternatives`,
        titleProposalSchema,
        { method: 'POST', body: { currentTitle }, signal: controller.signal },
      );
      if (!controller.signal.aborted) setResult(value);
    })().catch((error) => {
      if (!controller.signal.aborted)
        setError(
          error instanceof Error ? error.message : 'Could not suggest titles',
        );
    });
    return () => controller.abort();
  }, [documentId, currentTitle, attempt]);
  return (
    <AlternativesDialog
      title="Alternative titles"
      original={currentTitle || 'Untitled'}
      loadingMessage="Finding five different angles…"
      options={
        result
          ? Object.entries(result.alternatives).map(([id, text]) => ({
              id,
              text,
              label:
                Object.entries(titleDirections).find(
                  ([key]) => key === id,
                )?.[1] ?? id,
            }))
          : []
      }
      error={error}
      onRegenerate={() => setAttempt((value) => value + 1)}
      onClose={onClose}
      applying={applying}
      onApply={async (title) => {
        if (!result) return;
        setApplying(true);
        setError('');
        try {
          await api(`/api/documents/${documentId}`, documentSchema, {
            method: 'PATCH',
            body: { revision: result.revision, patch: { title } },
          });
          await client.invalidateQueries();
          onClose();
        } catch (error) {
          setError(
            error instanceof Error ? error.message : 'Could not apply title',
          );
        } finally {
          setApplying(false);
        }
      }}
    />
  );
}
