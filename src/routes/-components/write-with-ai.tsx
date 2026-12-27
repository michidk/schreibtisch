import { useEffect, useRef, useState } from 'react';
import type { SlateEditor } from 'platejs';
import { z } from 'zod';
import { api } from '../../lib/api';
import { completionContext } from '../../modules/documents/completion';
import { insertMarkdown } from '../../modules/documents/editor-commands';
import { Button } from '../../components/ui/button';
import { Textarea } from '../../components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';

export function WriteWithAI({
  editor,
  documentId,
  onClose,
}: {
  editor: SlateEditor;
  documentId: string;
  onClose: () => void;
}) {
  const [instruction, setInstruction] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const write = async () => {
    const context = completionContext(editor);
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    try {
      const result = await api(
        `/api/documents/${documentId}/write`,
        z.object({ text: z.string().min(1) }),
        {
          method: 'POST',
          body: {
            instruction,
            prefix: context.prefix.slice(-3000),
            suffix: context.suffix.slice(0, 1000),
          },
          signal: controller.signal,
        },
      );
      if (controller.signal.aborted) return;
      insertMarkdown(editor, result.text);
      onClose();
    } catch (error) {
      if (controller.signal.aborted) return;
      setError(error instanceof Error ? error.message : 'Could not write text');
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="refinement-dialog">
        <DialogHeader>
          <DialogTitle>Write with AI</DialogTitle>
          <DialogDescription>
            The text is inserted at the cursor. Undo removes it.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void write();
          }}
        >
          <label htmlFor="write-instruction">What should AI write here?</label>
          <Textarea
            id="write-instruction"
            placeholder="A short introduction to this section…"
            value={instruction}
            maxLength={2000}
            onChange={(event) => setInstruction(event.target.value)}
            disabled={busy}
            autoFocus
            rows={3}
          />
          {error && (
            <p role="alert" className="field-conflict">
              {error}
            </p>
          )}
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            disabled={busy || !instruction.trim()}
          >
            {busy ? 'Writing…' : 'Write'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
