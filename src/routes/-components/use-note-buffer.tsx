import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { api, noteSchema, type Note } from '../../lib/api';

const bufferSchema = z.object({
  title: z.string(),
  body: z.string(),
  baseTitle: z.string(),
  baseBody: z.string(),
  revision: z.number().int(),
});
type Buffer = z.infer<typeof bufferSchema>;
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
