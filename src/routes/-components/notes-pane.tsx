import { isImageNoteAnchor } from '../../modules/documents/note-anchor';
import { IconButton } from '../../components/icon-button';
import { NoteActions } from '../../components/note-actions';
import { TagPicker } from '../../components/tag-picker';
import { ScrollArea } from '../../components/ui/scroll-area';
import { Markdown, MarkdownEditor } from '../../components/markdown';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import {
  Plus,
  Trash2,
  Link2,
  X,
  Archive,
  ArrowLeft,
  Pencil,
} from 'lucide-react';
import { api, noteSchema, okSchema, type Note } from '../../lib/api';
import { textBufferSchema } from '../../modules/documents/text-buffer';
import { dirty, fromNote, useNoteBuffer } from './use-note-buffer';
import { Button } from '../../components/ui/button';

const date = (timestamp: number) =>
  new Date(timestamp).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

export function NotesPane({
  documentId,
  notes,
  onAttachNote,
  onRevealNote,
  invalidate,
}: {
  documentId: string;
  notes: Note[];
  onAttachNote?: (id: string) => void;
  onRevealNote?: (id: string) => void;
  invalidate: () => void;
}) {
  const key = `schreibtisch.new-notes:${documentId}`;
  const [pending, setPending] = useState<string[]>(() => {
    let ids: string[] = [];
    try {
      ids = z
        .array(z.uuid())
        .parse(JSON.parse(localStorage.getItem(key) ?? '[]'));
    } catch {}
    const legacyKey = `schreibtisch.buffer:${documentId}:notes`;
    try {
      const legacy = textBufferSchema.safeParse(
        JSON.parse(localStorage.getItem(legacyKey) ?? 'null'),
      );
      if (
        legacy.success &&
        legacy.data.text !== legacy.data.base &&
        legacy.data.text.trim()
      ) {
        const id = crypto.randomUUID();
        localStorage.setItem(
          `schreibtisch.note-buffer:${documentId}:${id}`,
          JSON.stringify({ ...fromNote(), body: legacy.data.text }),
        );
        ids = [id, ...ids];
        localStorage.setItem(key, JSON.stringify(ids));
        localStorage.removeItem(legacyKey);
      }
    } catch {}
    return ids;
  });
  useEffect(() => {
    localStorage.setItem(key, JSON.stringify(pending));
  }, [key, pending]);
  useEffect(() => {
    setPending((ids) =>
      ids.filter((id) => !notes.some((note) => note.id === id)),
    );
  }, [notes]);
  const [showArchived, setShowArchived] = useState(false);
  const visibleNotes = notes.filter((note) => note.archived === showArchived);
  const ids = [
    ...(showArchived ? [] : pending).filter(
      (id) => !notes.some((note) => note.id === id),
    ),
    ...visibleNotes.map((note) => note.id),
  ];
  return (
    <ScrollArea className="pane-scroll notes-pane">
      <div className="pane-heading">
        <h2>
          {showArchived ? 'Archived notes' : 'Notes'}{' '}
          <span className="count">{ids.length}</span>
        </h2>
        <IconButton
          aria-label={
            showArchived
              ? 'Back to notes'
              : `Show archived notes (${notes.filter((note) => note.archived).length})`
          }
          description="Archived notes are kept separately from active notes."
          onClick={() => setShowArchived((value) => !value)}
        >
          {showArchived ? <ArrowLeft /> : <Archive />}
        </IconButton>
        <IconButton
          aria-label="New note"
          description="Start typing a note. The title is optional; changes save automatically."
          onClick={() => {
            setShowArchived(false);
            setPending((ids) => [crypto.randomUUID(), ...ids]);
          }}
        >
          <Plus />
        </IconButton>
      </div>
      {showArchived && ids.length === 0 && (
        <p className="pane-hint">No archived notes.</p>
      )}
      {!showArchived && ids.length === 0 && (
        <button
          className="new-note"
          onClick={() => setPending([crypto.randomUUID()])}
        >
          Take a note…
        </button>
      )}
      {ids.map((id) => (
        <NoteCard
          key={id}
          id={id}
          documentId={documentId}
          note={notes.find((note) => note.id === id)}
          onAttach={onAttachNote ? () => onAttachNote(id) : undefined}
          onReveal={onRevealNote ? () => onRevealNote(id) : undefined}
          invalidate={invalidate}
          onDelete={() =>
            setPending((ids) => ids.filter((item) => item !== id))
          }
        />
      ))}
    </ScrollArea>
  );
}
function NoteCard({
  id,
  documentId,
  note,
  onAttach,
  onReveal,
  invalidate,
  onDelete,
}: {
  id: string;
  documentId: string;
  note?: Note;
  onAttach?: () => void;
  onReveal?: () => void;
  invalidate: () => void;
  onDelete: () => void;
}) {
  const { key, buffer, change, busy, setBusy, setError, conflict, status } =
    useNoteBuffer(documentId, id, note, invalidate);
  const [editing, setEditing] = useState(!note || dirty(buffer));
  const [confirmDelete, setConfirmDelete] = useState(false);
  return (
    <article className="note-card" id={`note-${id}`}>
      {note?.anchor && (
        <div className="note-attachment">
          <button
            type="button"
            className="note-excerpt"
            onClick={onReveal}
            aria-label="Go to attached text or image"
          >
            {isImageNoteAnchor(note.anchor) && 'Image: '}
            {note.anchor.text}
          </button>
          {!note.archived && (
            <IconButton
              type="button"
              size="icon-xs"
              variant="ghost"
              className="note-unlink"
              aria-label="Remove linked selection"
              title="Remove linked selection"
              disabled={busy || dirty(buffer)}
              onClick={async () => {
                setBusy(true);
                setError('');
                try {
                  await api(
                    `/api/documents/${documentId}/notes/${id}/attachment`,
                    noteSchema,
                    {
                      method: 'PUT',
                      body: { revision: note.revision, anchor: null },
                    },
                  );
                  invalidate();
                } catch (error) {
                  setError(
                    error instanceof Error
                      ? error.message
                      : 'Could not unlink selection',
                  );
                } finally {
                  setBusy(false);
                }
              }}
            >
              <X />
            </IconButton>
          )}
        </div>
      )}
      {note && (
        <TagPicker documentId={documentId} target={{ kind: 'note', id }} />
      )}
      {note?.archived || !editing ? (
        <>
          <h3 className="note-title">
            {buffer.title || note?.title || new Date().toLocaleDateString()}
          </h3>
          <Markdown>{buffer.body}</Markdown>
        </>
      ) : (
        <>
          <input
            className="note-title"
            aria-label="Note title"
            placeholder={new Date().toLocaleDateString()}
            value={buffer.title}
            onChange={(e) => change({ ...buffer, title: e.target.value })}
            maxLength={300}
          />
          <MarkdownEditor
            documentId={documentId}
            className="note-body"
            disabled={note?.archived}
            aria-label="Note text"
            autoFocus
            placeholder="Take a note…"
            value={buffer.body}
            onChange={(body) => change({ ...buffer, body })}
            maxLength={80000}
          />
        </>
      )}
      {status}
      <div className="note-footer">
        <div>
          {note ? (
            <>
              <time dateTime={new Date(note.createdAt).toISOString()}>
                Created {date(note.createdAt)}
              </time>
              <time dateTime={new Date(note.updatedAt).toISOString()}>
                Edited {date(note.updatedAt)}
              </time>
            </>
          ) : (
            <span>New note</span>
          )}
          {busy && <span>Saving…</span>}
        </div>
        {note ? (
          <div className="note-card-actions">
            {!note.archived && (
              <IconButton
                aria-label={editing ? 'Finish editing note' : 'Edit note'}
                disabled={editing && (busy || dirty(buffer) || conflict)}
                onClick={() => setEditing((value) => !value)}
              >
                {editing ? <X /> : <Pencil />}
              </IconButton>
            )}
            {!note.anchor && !note.archived && onAttach && (
              <IconButton
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label="Link to selected text"
                title="Link to selected text"
                disabled={busy || dirty(buffer)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={onAttach}
              >
                <Link2 />
              </IconButton>
            )}
            <NoteActions
              note={note}
              disabled={busy || dirty(buffer)}
              onChanged={invalidate}
            />
          </div>
        ) : confirmDelete ? (
          <div className="note-delete-actions">
            <Button
              size="xs"
              variant="ghost"
              onClick={() => setConfirmDelete(false)}
            >
              Cancel
            </Button>
            <Button
              size="xs"
              variant="destructive"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  if (buffer.revision)
                    await api(
                      `/api/documents/${documentId}/notes/${id}`,
                      okSchema,
                      { method: 'DELETE', body: { revision: buffer.revision } },
                    );
                  localStorage.removeItem(key);
                  onDelete();
                  invalidate();
                } catch (e) {
                  setError(
                    e instanceof Error ? e.message : 'Could not delete note',
                  );
                } finally {
                  setBusy(false);
                }
              }}
            >
              Delete
            </Button>
          </div>
        ) : (
          <IconButton
            size="icon-xs"
            variant="ghost"
            aria-label="Delete note"
            disabled={busy}
            onClick={() => setConfirmDelete(true)}
          >
            <Trash2 />
          </IconButton>
        )}
      </div>
    </article>
  );
}
