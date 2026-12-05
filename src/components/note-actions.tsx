import { IconButton } from './icon-button';
import { useState } from 'react';
import { Archive, ArchiveRestore, Check, Pencil, Trash2 } from 'lucide-react';
import { api, noteSchema, okSchema, type Note } from '../lib/api';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './ui/dialog';

export function NoteActions({
  note,
  onEdit,
  editing = false,
  onChanged,
  disabled = false,
}: {
  note: Note;
  /** Toggles edit mode; the button shows a finish action while editing. */
  onEdit?: () => void;
  editing?: boolean;
  onChanged: () => void;
  disabled?: boolean;
}) {
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await action();
      onChanged();
    } catch (error) {
      setError(
        error instanceof Error ? error.message : 'Could not change note',
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="note-icon-actions">
        {onEdit && !note.archived && (
          <IconButton
            variant="ghost"
            size="icon-xs"
            aria-label={editing ? 'Finish editing note' : 'Edit note'}
            description={
              editing
                ? 'Show the note as formatted text. Changes save automatically.'
                : 'Edit the title and text. Changes save automatically.'
            }
            disabled={disabled || busy}
            onClick={onEdit}
          >
            {editing ? <Check /> : <Pencil />}
          </IconButton>
        )}
        <IconButton
          variant="ghost"
          size="icon-xs"
          aria-label={note.archived ? 'Restore note' : 'Archive note'}
          description={
            note.archived
              ? 'Return this note to the document and its annotations.'
              : 'Hide this note from the document. You can restore it from archived notes.'
          }
          disabled={disabled || busy}
          onClick={() =>
            void run(() =>
              api(
                `/api/documents/${note.documentId}/notes/${note.id}/archive`,
                noteSchema,
                {
                  method: 'PUT',
                  body: { revision: note.revision, archived: !note.archived },
                },
              ),
            )
          }
        >
          {note.archived ? <ArchiveRestore /> : <Archive />}
        </IconButton>
        <IconButton
          variant="ghost"
          size="icon-xs"
          aria-label="Delete note"
          description="Permanently delete this note after confirming."
          disabled={disabled || busy}
          onClick={() => setDeleting(true)}
        >
          <Trash2 />
        </IconButton>
      </div>
      {error && (
        <p role="alert" className="field-conflict">
          {error}
        </p>
      )}
      <Dialog
        open={deleting}
        onOpenChange={(open) => {
          if (!busy) setDeleting(open);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete note?</DialogTitle>
          </DialogHeader>
          <p>“{note.title}” will be permanently deleted.</p>
          {error && (
            <p role="alert" className="field-conflict">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => setDeleting(false)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await api(
                    `/api/documents/${note.documentId}/notes/${note.id}`,
                    okSchema,
                    { method: 'DELETE', body: { revision: note.revision } },
                  );
                  localStorage.removeItem(
                    `schreibtisch.note-buffer:${note.documentId}:${note.id}`,
                  );
                  setDeleting(false);
                })
              }
            >
              Delete note
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
