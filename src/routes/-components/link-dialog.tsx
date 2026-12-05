import { useState } from 'react';
import type { SlateEditor } from 'platejs';
import { applyLink, captureLink } from '../../modules/documents/links';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';

export function LinkDialog({
  editor,
  passage,
  onClose,
}: {
  editor: SlateEditor;
  passage: NonNullable<ReturnType<typeof captureLink>>;
  onClose: () => void;
}) {
  const [url, setUrl] = useState(passage.url);
  const [error, setError] = useState('');
  const save = (value: string | null) => {
    try {
      applyLink(editor, passage, value);
      onClose();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not edit link');
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{passage.url ? 'Edit link' : 'Insert link'}</DialogTitle>
        </DialogHeader>
        <form
          className="link-form"
          onSubmit={(event) => {
            event.preventDefault();
            event.stopPropagation();
            save(url);
          }}
        >
          <p className="link-selected-text">{passage.text}</p>
          <label htmlFor="editor-link-url">Link address</label>
          <input
            id="editor-link-url"
            className="field"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="https://example.com"
            autoFocus
            autoComplete="url"
            maxLength={4000}
          />
          {error && (
            <p role="alert" className="field-conflict">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            {passage.url && (
              <Button variant="ghost" onClick={() => save(null)}>
                Remove link
              </Button>
            )}
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!url.trim()}>
              Apply
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
