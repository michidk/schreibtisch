import { useState } from 'react';
import { Button } from '../../components/ui/button';
import { ActionTooltip } from '../../components/action-tooltip';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { parseEmbedUrl } from '../../modules/documents/embeds';

export function EmbedDialog({
  onInsert,
  onClose,
}: {
  onInsert: (url: string) => void;
  onClose: () => void;
}) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent finalFocus={false}>
        <DialogHeader>
          <DialogTitle>Insert embed</DialogTitle>
          <DialogDescription>
            Add a YouTube video or GitHub Gist after the current paragraph.
            Embeds load external content; private or unavailable content may not
            appear.
          </DialogDescription>
        </DialogHeader>
        <form
          className="link-form embed-form"
          onSubmit={(event) => {
            event.preventDefault();
            event.stopPropagation();
            try {
              if (!parseEmbedUrl(url))
                throw new Error(
                  'Enter a valid HTTPS YouTube video or GitHub Gist URL.',
                );
              onInsert(url);
            } catch (error) {
              setError(
                error instanceof Error
                  ? error.message
                  : 'Could not insert embed.',
              );
            }
          }}
        >
          <label htmlFor="editor-embed-url">Video or Gist URL</label>
          <input
            id="editor-embed-url"
            className="field"
            type="url"
            value={url}
            onChange={(event) => {
              setUrl(event.target.value);
              setError('');
            }}
            placeholder="https://www.youtube.com/watch?v=…"
            autoFocus
            autoComplete="off"
            maxLength={4000}
            required
            aria-invalid={!!error}
            aria-describedby={error ? 'editor-embed-error' : undefined}
          />
          {error && (
            <p id="editor-embed-error" role="alert" className="field-conflict">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <ActionTooltip
              label="Insert embed"
              description="Add playable video or a scrollable Gist to this document."
            >
              <Button type="submit" disabled={!url.trim()}>
                Insert embed
              </Button>
            </ActionTooltip>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
