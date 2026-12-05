import { IconButton } from '../../components/icon-button';
import { TagPicker } from '../../components/tag-picker';
import { ScrollArea } from '../../components/ui/scroll-area';
import { Markdown, MarkdownEditor } from '../../components/markdown';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { ExternalLink, Globe, Plus, Trash2, Pencil, X } from 'lucide-react';
import {
  api,
  savedReferenceSchema,
  type Document,
  type Reference,
} from '../../lib/api';
import { Button } from '../../components/ui/button';
const newReferenceSchema = z.object({
  url: z.string(),
  title: z.string(),
  notes: z.string(),
});
const bufferSchema = z.object({ text: z.string(), base: z.string() });

export function ReferencesPane({
  document,
  patch,
  invalidate,
}: {
  document: Document;
  patch: (
    patch: Record<string, unknown>,
    revision?: number,
  ) => Promise<unknown>;
  invalidate: () => void;
}) {
  const draftKey = `schreibtisch.reference-draft:${document.id}`;
  const [initial] = useState(() => {
    try {
      return newReferenceSchema.parse(
        JSON.parse(localStorage.getItem(draftKey) ?? 'null'),
      );
    } catch {
      return { url: '', title: '', notes: '' };
    }
  });
  const [adding, setAdding] = useState(
    !!(initial.url || initial.title || initial.notes),
  );
  const [url, setUrl] = useState(initial.url);
  const [title, setTitle] = useState(initial.title);
  const [notes, setNotes] = useState(initial.notes);
  useEffect(() => {
    try {
      if (url || title || notes)
        localStorage.setItem(draftKey, JSON.stringify({ url, title, notes }));
      else localStorage.removeItem(draftKey);
    } catch {}
  }, [draftKey, url, title, notes]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <ScrollArea className="pane-scroll">
      <div className="pane-heading">
        <h2>
          References <span className="count">{document.references.length}</span>
        </h2>
        <IconButton
          aria-label={adding ? 'Close new reference' : 'Add reference'}
          description="Save a source URL. Its title and description are fetched automatically."
          disabled={busy}
          onClick={() => setAdding((value) => !value)}
        >
          {adding ? <X /> : <Plus />}
        </IconButton>
      </div>
      {!adding && !document.references.length && (
        <div className="pane-empty-state">
          <p>Keep sources and research notes alongside your writing.</p>
          <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
            <Plus /> Add reference
          </Button>
        </div>
      )}
      {adding && (
        <form
          className="pane-form"
          onSubmit={async (event) => {
            event.preventDefault();
            setBusy(true);
            setError('');
            try {
              await api(
                `/api/documents/${document.id}/references`,
                savedReferenceSchema,
                { method: 'POST', body: { url, title, notes } },
              );
              try {
                localStorage.removeItem(draftKey);
              } catch {}
              setUrl('');
              setTitle('');
              setNotes('');
              setAdding(false);
              invalidate();
            } catch (e) {
              setError(
                e instanceof Error ? e.message : 'Could not add reference',
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          <label className="pane-field-label">Source URL</label>
          <input
            autoFocus
            className="field"
            required
            type="url"
            maxLength={4000}
            placeholder="https://…"
            aria-label="Reference URL"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            disabled={busy}
          />
          <p className="pane-hint">
            Paste a URL to fetch its title, icon, and description.
          </p>
          <details className="reference-options">
            <summary>Title and notes (optional)</summary>
            <input
              className="field"
              placeholder="Title (optional)"
              aria-label="Reference title (optional)"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={500}
              disabled={busy}
            />
            <MarkdownEditor
              documentId={document.id}
              className="field"
              rows={3}
              placeholder="Your notes (optional)"
              aria-label="Reference notes (optional)"
              value={notes}
              onChange={setNotes}
              maxLength={30000}
              disabled={busy}
            />
          </details>
          {error && (
            <p role="alert" className="field-conflict">
              {error}
            </p>
          )}
          <Button size="sm" variant="secondary" type="submit" disabled={busy}>
            <Plus />
            {busy ? 'Adding…' : 'Add reference'}
          </Button>
        </form>
      )}
      {document.references.map((reference) => (
        <ReferenceCard
          key={reference.id}
          reference={reference}
          documentId={document.id}
          invalidate={invalidate}
          onRemove={() =>
            patch(
              {
                references: document.references.filter(
                  (r) => r.id !== reference.id,
                ),
              },
              document.revision,
            )
          }
        />
      ))}
    </ScrollArea>
  );
}
function ReferenceCard({
  reference,
  documentId,
  invalidate,
  onRemove,
}: {
  reference: Reference;
  documentId: string;
  invalidate: () => void;
  onRemove: () => Promise<unknown>;
}) {
  const key = `schreibtisch.reference-notes:${documentId}:${reference.id}`;
  const [buffer, setBuffer] = useState(() => {
    try {
      const saved = bufferSchema.safeParse(
        JSON.parse(localStorage.getItem(key) ?? 'null'),
      );
      if (saved.success && saved.data.text !== saved.data.base)
        return saved.data;
    } catch {}
    return { text: reference.notes, base: reference.notes };
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [brokenIcon, setBrokenIcon] = useState(false);
  const dirty = buffer.text !== buffer.base;
  const conflict = dirty && buffer.base !== reference.notes;
  useEffect(() => {
    if (!dirty) setBuffer({ text: reference.notes, base: reference.notes });
  }, [reference.notes]);
  const change = (text: string, base = buffer.base) => {
    localStorage.setItem(key, JSON.stringify({ text, base }));
    setBuffer({ text, base });
    setError('');
  };
  return (
    <article className="reference-card">
      <a href={reference.url} target="_blank" rel="noreferrer">
        {reference.icon && !brokenIcon ? (
          <img
            className="reference-icon"
            src={reference.icon}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setBrokenIcon(true)}
          />
        ) : (
          <Globe size={16} />
        )}
        <span>{reference.title || new URL(reference.url).hostname}</span>
        <ExternalLink size={12} />
      </a>
      <span className="reference-domain">
        {new URL(reference.url).hostname}
      </span>
      {reference.description && <p>{reference.description}</p>}
      {reference.excerpt && (
        <details>
          <summary>Source excerpt</summary>
          <p>{reference.excerpt}</p>
        </details>
      )}
      <TagPicker
        documentId={documentId}
        target={{ kind: 'reference', id: reference.id }}
      />
      {editing || dirty ? (
        <MarkdownEditor
          documentId={documentId}
          autoFocus
          className="field reference-notes"
          rows={3}
          aria-label={`Notes for ${reference.title}`}
          placeholder="Add your notes…"
          value={buffer.text}
          onChange={change}
          maxLength={30000}
        />
      ) : (
        <div className="reference-note-summary">
          {buffer.text && <Markdown>{buffer.text}</Markdown>}
          <Button size="xs" variant="ghost" onClick={() => setEditing(true)}>
            <Pencil /> {buffer.text ? 'Edit notes' : 'Add notes'}
          </Button>
        </div>
      )}
      {conflict && (
        <p className="field-conflict">
          These notes changed elsewhere.{' '}
          <button onClick={() => change(reference.notes, reference.notes)}>
            Use saved
          </button>{' '}
          <button onClick={() => change(buffer.text, reference.notes)}>
            Keep mine
          </button>
        </p>
      )}
      {error && (
        <p role="alert" className="field-conflict">
          {error}
        </p>
      )}
      <div className="reference-actions">
        {confirmRemove ? (
          <Button
            variant="destructive"
            size="xs"
            disabled={busy}
            aria-label={`Confirm removal of ${reference.title}`}
            onClick={async () => {
              setBusy(true);
              try {
                const result = await onRemove();
                if (result !== false) localStorage.removeItem(key);
              } catch (e) {
                setError(
                  e instanceof Error ? e.message : 'Could not remove reference',
                );
              } finally {
                setBusy(false);
              }
            }}
          >
            <Trash2 size={12} />
            Remove reference
          </Button>
        ) : (
          <IconButton
            aria-label={`Remove ${reference.title}`}
            description="Remove this reference and its notes from the document."
            disabled={busy}
            onClick={() => setConfirmRemove(true)}
          >
            <Trash2 />
          </IconButton>
        )}
        {confirmRemove && (
          <Button
            size="xs"
            variant="ghost"
            disabled={busy}
            onClick={() => setConfirmRemove(false)}
          >
            Cancel
          </Button>
        )}
        {editing && !dirty && (
          <Button size="xs" variant="ghost" onClick={() => setEditing(false)}>
            Done
          </Button>
        )}
        {dirty && (
          <Button
            size="xs"
            variant="secondary"
            disabled={busy || conflict}
            onClick={async () => {
              const snapshot = buffer;
              setBusy(true);
              setError('');
              try {
                const saved = await api(
                  `/api/documents/${documentId}/references/${reference.id}`,
                  savedReferenceSchema,
                  {
                    method: 'PATCH',
                    body: { notes: snapshot.text, baseNotes: snapshot.base },
                  },
                );
                setBuffer((current) => {
                  const next = { text: current.text, base: saved.notes };
                  localStorage.setItem(key, JSON.stringify(next));
                  return next;
                });
                setEditing(false);
                invalidate();
              } catch (e) {
                setError(
                  e instanceof Error ? e.message : 'Could not save notes',
                );
                invalidate();
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? 'Saving…' : 'Save notes'}
          </Button>
        )}
      </div>
    </article>
  );
}
