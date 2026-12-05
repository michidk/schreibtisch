import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { api, noteSchema, type Note } from '../../lib/api';
import { Markdown, MarkdownEditor } from '../../components/markdown';

const bufferSchema = z.object({
  title: z.string(),
  body: z.string(),
  baseTitle: z.string(),
  baseBody: z.string(),
  revision: z.number().int(),
});
export type Buffer = z.infer<typeof bufferSchema>;
export const fromNote = (note?: Note): Buffer => ({
  title: note?.title ?? '',
  body: note?.body ?? '',
  baseTitle: note?.title ?? '',
  baseBody: note?.body ?? '',
  revision: note?.revision ?? 0,
});
export const dirty = (buffer: Buffer) =>
  buffer.title !== buffer.baseTitle || buffer.body !== buffer.baseBody;

/** Local note draft that autosaves and detects edits made elsewhere. Shared by the notes pane and annotations. */
export function useNoteBuffer(
  documentId: string,
  id: string,
  note: Note | undefined,
  invalidate: () => void,
) {
  const key = `schreibtisch.note-buffer:${documentId}:${id}`;
  const [buffer, setBuffer] = useState<Buffer>(() => {
    try {
      const saved = bufferSchema.safeParse(
        JSON.parse(localStorage.getItem(key) ?? 'null'),
      );
      if (saved.success && dirty(saved.data)) return saved.data;
    } catch {}
    return fromNote(note);
  });
  const latest = useRef(buffer);
  latest.current = buffer;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [retry, setRetry] = useState(0);
  const change = (next: Buffer) => {
    latest.current = next;
    localStorage.setItem(key, JSON.stringify(next));
    setBuffer(next);
    setError('');
  };
  useEffect(() => {
    if (busy || !note || note.revision <= latest.current.revision) return;
    if (dirty(latest.current)) setConflict(true);
    else change(fromNote(note));
  }, [note, busy]);
  useEffect(() => {
    if (!dirty(buffer) || busy || conflict || error || note?.archived) return;
    const timer = setTimeout(async () => {
      const snapshot = latest.current;
      if (!snapshot.revision && !snapshot.title.trim() && !snapshot.body.trim())
        return;
      setBusy(true);
      try {
        const saved = await api(
          `/api/documents/${documentId}/notes${snapshot.revision ? `/${id}` : ''}`,
          noteSchema,
          {
            method: snapshot.revision ? 'PATCH' : 'POST',
            body: {
              id,
              title: snapshot.title,
              body: snapshot.body,
              revision: snapshot.revision,
            },
          },
        );
        const current = latest.current;
        const next = {
          ...current,
          title: current.title === snapshot.title ? saved.title : current.title,
          baseTitle: saved.title,
          baseBody: saved.body,
          revision: saved.revision,
        };
        latest.current = next;
        localStorage.setItem(key, JSON.stringify(next));
        setBuffer(next);
        invalidate();
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not save note');
        invalidate();
      } finally {
        setBusy(false);
      }
    }, 700);
    return () => clearTimeout(timer);
  }, [buffer, busy, conflict, error, retry, documentId, id, note?.archived]);
  return {
    key,
    buffer,
    change,
    busy,
    setBusy,
    error,
    setError,
    conflict,
    status: (
      <>
        {conflict && (
          <div className="field-conflict">
            This note changed elsewhere. Your text is preserved.
            <button
              onClick={() => {
                if (note) change(fromNote(note));
                setConflict(false);
              }}
            >
              Use saved
            </button>
            <button
              onClick={() => {
                if (note)
                  change({
                    ...buffer,
                    baseTitle: note.title,
                    baseBody: note.body,
                    revision: note.revision,
                  });
                setConflict(false);
              }}
            >
              Keep mine
            </button>
          </div>
        )}
        {error && (
          <div role="alert" className="field-conflict">
            {error}{' '}
            <button
              onClick={() => {
                setError('');
                setRetry((n) => n + 1);
              }}
            >
              Retry
            </button>
          </div>
        )}
      </>
    ),
  };
}

/** Note title and text: rendered by default, editable after clicking the text or the edit action. */
export function NoteFields({
  documentId,
  buffer,
  change,
  editing,
  onEdit,
  placeholder,
}: {
  documentId: string;
  buffer: Buffer;
  change: (next: Buffer) => void;
  editing: boolean;
  onEdit?: () => void;
  placeholder: string;
}) {
  if (!editing)
    return (
      <div
        className="note-view"
        data-editable={onEdit ? '' : undefined}
        onClick={(event) => {
          // Links inside the note stay clickable instead of entering edit mode.
          if (event.target instanceof Element && event.target.closest('a'))
            return;
          onEdit?.();
        }}
      >
        <h3 className="note-title">{buffer.title || placeholder}</h3>
        {buffer.body ? (
          <Markdown>{buffer.body}</Markdown>
        ) : (
          <p className="pane-hint">Empty note</p>
        )}
      </div>
    );
  return (
    <>
      <input
        className="note-title"
        aria-label="Note title"
        placeholder={placeholder}
        value={buffer.title}
        onChange={(event) => change({ ...buffer, title: event.target.value })}
        maxLength={300}
      />
      <MarkdownEditor
        documentId={documentId}
        className="note-body"
        aria-label="Note text"
        autoFocus
        placeholder="Take a note…"
        value={buffer.body}
        onChange={(body) => change({ ...buffer, body })}
        maxLength={80000}
      />
    </>
  );
}
