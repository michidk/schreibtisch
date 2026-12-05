import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { LoaderCircle } from 'lucide-react';
import { api } from '../../lib/api';
import {
  learnedStyleSchema,
  writingStyleSchema,
} from '../../modules/settings/writing-style';
import { MarkdownEditor } from '../../components/markdown';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';

type Proposal = ReturnType<typeof learnedStyleSchema.parse>;
export function LearnWritingStyle({
  documentId,
  title,
  onClose,
}: {
  documentId: string;
  title: string;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [specification, setSpecification] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    void api(`/api/documents/${documentId}/learn-style`, learnedStyleSchema, {
      method: 'POST',
      signal: controller.signal,
    })
      .then((result) => {
        if (controller.signal.aborted) return;
        setProposal(result);
        setSpecification(result.specification);
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setError(
            error instanceof Error
              ? error.message
              : 'Could not learn writing style',
          );
      });
    return () => controller.abort();
  }, [documentId, attempt]);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent className="learn-style-dialog">
        <DialogHeader>
          <DialogTitle>Learn writing style</DialogTitle>
        </DialogHeader>
        {!proposal && !error && (
          <div className="alternative-loading" role="status">
            <LoaderCircle aria-hidden="true" />
            Analyzing “{title}”…
          </div>
        )}
        {error && (
          <p role="alert" className="field-conflict">
            {error}
          </p>
        )}
        {proposal && (
          <>
            <p className="pane-hint">
              Proposed writing style for {proposal.projectName}. Existing
              project preferences are included. Review or edit before applying.
            </p>
            <MarkdownEditor
              aria-label="Learned writing style"
              value={specification}
              onChange={setSpecification}
              maxLength={30000}
            />
          </>
        )}
        <div className="dialog-actions">
          <Button variant="ghost" disabled={saving} onClick={onClose}>
            {proposal ? 'Discard' : 'Cancel'}
          </Button>
          {!proposal && error && (
            <Button
              variant="secondary"
              onClick={() => setAttempt((value) => value + 1)}
            >
              Try again
            </Button>
          )}
          {proposal && (
            <Button
              disabled={saving || !specification.trim()}
              onClick={async () => {
                setSaving(true);
                setError('');
                try {
                  await api(
                    `/api/writing-style/project/${proposal.projectId}`,
                    writingStyleSchema,
                    {
                      method: 'PUT',
                      body: { specification, revision: proposal.revision },
                    },
                  );
                  void client.invalidateQueries();
                  onClose();
                } catch (error) {
                  setError(
                    error instanceof Error
                      ? error.message
                      : 'Could not save writing style',
                  );
                } finally {
                  setSaving(false);
                }
              }}
            >
              {saving ? 'Saving…' : 'Apply to project'}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
