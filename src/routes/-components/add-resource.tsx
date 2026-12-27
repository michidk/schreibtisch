import { useState } from 'react';
import type { Document } from '../../lib/api';
import type { ImageValue } from '../../modules/metadata/schema';
import type { NewDocumentResource } from '../../modules/documents/append-resource';
import { ImagePicker } from './image-picker';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '../../components/ui/dialog';

export function AddResource({
  kind,
  atCursor,
  document,
  onAdd,
  onClose,
  invalidate,
}: {
  kind: 'Links' | 'Images';
  atCursor?: boolean;
  document: Document;
  onAdd: (resource: NewDocumentResource) => void;
  onClose: () => void;
  invalidate: () => void;
}) {
  const [url, setUrl] = useState('');
  const [text, setText] = useState('');
  const [image, setImage] = useState<ImageValue | null>(null);
  const [error, setError] = useState('');
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="add-resource-dialog">
        <DialogHeader>
          <DialogTitle>
            {kind === 'Links' ? 'Add link' : 'Add image'}
          </DialogTitle>
          <DialogDescription>
            {atCursor
              ? 'Add below the current paragraph.'
              : 'Add to the end of this document.'}
          </DialogDescription>
        </DialogHeader>
        <form
          className="pane-form"
          onSubmit={(event) => {
            event.preventDefault();
            try {
              if (kind === 'Links') onAdd({ kind: 'link', url, text });
              else {
                if (!image) throw new Error('Choose an image first.');
                onAdd({ kind: 'image', image });
              }
              onClose();
            } catch (error) {
              setError(
                error instanceof Error
                  ? error.message
                  : 'Could not add to document',
              );
            }
          }}
        >
          {kind === 'Links' ? (
            <>
              <label>
                Link address
                <input
                  className="field"
                  required
                  autoFocus
                  value={url}
                  onChange={(event) => setUrl(event.target.value)}
                  placeholder="https://example.com"
                  maxLength={4000}
                />
              </label>
              <label>
                Link text (optional)
                <input
                  className="field"
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  maxLength={1000}
                  placeholder="Use the address if left empty"
                />
              </label>
            </>
          ) : (
            <ImagePicker
              document={document}
              value={image}
              onChange={setImage}
              invalidate={invalidate}
            />
          )}
          {error && (
            <p role="alert" className="field-conflict">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={kind === 'Links' ? !url.trim() : !image}
            >
              Add to document
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
