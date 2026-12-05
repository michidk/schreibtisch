import { useQuery } from '@tanstack/react-query';
import { documentTagsQuery } from '../../modules/tags/queries';
import {
  noteHighlightColors,
  noteHighlightBackground,
} from '../../modules/documents/note-highlights';
import {
  useAnnotationsHidden,
  annotationRailMinWidth,
} from '../../modules/documents/annotation-preferences';
import { NoteActions } from '../../components/note-actions';
import { TagPicker } from '../../components/tag-picker';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  TextApi,
  RangeApi,
  type SlateEditor,
  type NodeEntry,
  type TRange,
} from 'platejs';
import { useEditorSelector } from 'platejs/react';
import type { Note } from '../../lib/api';
import { api, noteSchema } from '../../lib/api';
import type { NoteAnchor } from '../../modules/documents/note-anchor';
import {
  resolveNoteAnchor,
  resolveNoteImage,
  isImageNoteAnchor,
} from '../../modules/documents/note-anchor';
import { MarkdownEditor } from '../../components/markdown';
import { ActionTooltip } from '../../components/action-tooltip';
import { NoteFields, useNoteBuffer } from './note-buffer';
import { Button } from '../../components/ui/button';
import { AnnotationMargin, type MarginAnnotation } from './annotation-margin';

type AnchoredNote = { id: string; range: TRange | null; colors: string[] };

export function noteDecorations(entry: NodeEntry, notes: AnchoredNote[]) {
  if (!TextApi.isText(entry[0])) return [];
  const [node, path] = entry;
  return notes.flatMap(({ id, range, colors }) => {
    if (!range) return [];
    const intersection = RangeApi.intersection(range, {
      anchor: { path, offset: 0 },
      focus: { path, offset: TextApi.isText(node) ? node.text.length : 0 },
    });
    return intersection
      ? [
          {
            ...intersection,
            noteId: id,
            noteBackground: noteHighlightBackground(colors),
            noteColor: colors[0],
          },
        ]
      : [];
  });
}

export function AnnotatedContent({
  editor,
  documentId,
  generation,
  notes,
  draft,
  onCancelDraft,
  onSaved,
  flush,
  review,
  reviews = [],
  children,
}: {
  editor: SlateEditor;
  documentId: string;
  generation: number;
  notes: Note[];
  draft: NoteAnchor | null;
  onCancelDraft: () => void;
  onSaved: () => void;
  flush: () => Promise<void>;
  review: MarginAnnotation | null;
  reviews?: MarginAnnotation[];
  children: (notes: AnchoredNote[]) => ReactNode;
}) {
  useEditorSelector((editor) => editor.children, []);
  const tags = useQuery(documentTagsQuery(documentId));
  const colors = noteHighlightColors(tags.data);
  const sheet = useRef<HTMLDivElement>(null);
  const hidden = useAnnotationsHidden();
  const [narrow, setNarrow] = useState(true);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  useEffect(() => setEditingId(null), [activeId]);
  const collapsed = hidden || narrow;
  useLayoutEffect(() => {
    if (!sheet.current) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setNarrow(entry.contentRect.width < annotationRailMinWidth);
    });
    observer.observe(sheet.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => setActiveId(null), [collapsed]);
  useEffect(() => {
    if (collapsed && (draft || review))
      setActiveId(draft ? 'new-note' : (review?.id ?? null));
  }, [collapsed, draft?.id, review?.id]);
  useEffect(() => {
    if (collapsed && reviews.length)
      setActiveId((id) =>
        reviews.some((item) => item.id === id) ? id : (reviews[0]?.id ?? null),
      );
  }, [collapsed, reviews.map((item) => item.id).join(',')]);
  useEffect(() => {
    const container = sheet.current;
    if (!container) return;
    const reveal = (event: Event) => {
      if (
        collapsed &&
        event instanceof CustomEvent &&
        typeof event.detail === 'string'
      )
        setActiveId(event.detail);
    };
    container.addEventListener('schreibtisch:reveal-annotation', reveal);
    return () =>
      container.removeEventListener('schreibtisch:reveal-annotation', reveal);
  }, [collapsed]);
  const target = (anchor: NoteAnchor) => {
    const range = resolveNoteAnchor(editor, anchor, documentId, generation);
    const image = resolveNoteImage(editor, anchor, documentId, generation);
    return {
      range,
      element: image
        ? () => {
            try {
              return editor.api.toDOMNode(image[0]) ?? undefined;
            } catch {
              return undefined;
            }
          }
        : undefined,
    };
  };
  const attached = notes
    .filter((note) => note.anchor && !note.archived)
    .map((note) => ({
      note,
      id: note.id,
      colors: colors.get(note.id) ?? [],
      ...(note.anchor
        ? target(note.anchor)
        : { range: null, element: undefined }),
    }));
  const items: MarginAnnotation[] = attached.map(
    ({ note, range, element }) => ({
      id: note.id,
      range,
      element,
      actions: (
        <div className="annotation-toolbar-row">
          <TagPicker
            documentId={documentId}
            target={{ kind: 'note', id: note.id }}
          />
          <NoteActions
            note={note}
            editing={editingId === note.id}
            onEdit={() =>
              setEditingId((id) => (id === note.id ? null : note.id))
            }
            onChanged={onSaved}
          />
        </div>
      ),
      content: (
        <AnnotationNote
          key={note.id}
          note={note}
          range={range}
          editor={editor}
          editing={editingId === note.id}
          onEdit={() => setEditingId(note.id)}
          invalidate={onSaved}
        />
      ),
    }),
  );
  if (draft)
    items.push({
      id: 'new-note',
      ...target(draft),
      content: (
        <NewPassageNote
          key={draft.id}
          anchor={draft}
          onCancel={onCancelDraft}
          onSaved={onSaved}
          flush={flush}
        />
      ),
    });
  if (review) items.push(review);
  items.push(...reviews);
  return (
    <div
      className={`annotated-sheet ${items.length && !collapsed ? 'has-annotations' : ''}`}
      ref={sheet}
      onClickCapture={(event) => {
        if (!collapsed || !(event.target instanceof HTMLElement)) return;
        const note = event.target.closest<HTMLElement>('[data-note-id]');
        if (note?.dataset.noteId) setActiveId(note.dataset.noteId);
      }}
    >
      <div className="annotated-text">{children(attached)}</div>
      <AnnotationMargin
        editor={editor}
        sheet={sheet}
        items={items}
        collapsed={collapsed}
        activeId={activeId}
        onDismiss={() => setActiveId(null)}
      />
    </div>
  );
}

function AnnotationNote({
  note,
  range,
  editor,
  editing,
  onEdit,
  invalidate,
}: {
  note: Note;
  range: TRange | null;
  editor: SlateEditor;
  editing: boolean;
  onEdit: () => void;
  invalidate: () => void;
}) {
  const { buffer, change, busy, status } = useNoteBuffer(
    note.documentId,
    note.id,
    note,
    invalidate,
  );
  return (
    <>
      <ActionTooltip
        label="Go to passage"
        description="Select the annotated text in the document."
      >
        <button
          type="button"
          className="note-excerpt"
          disabled={!range}
          onClick={() => {
            if (!range) return;
            editor.tf.select(range);
            editor.tf.focus();
          }}
        >
          {note.anchor && isImageNoteAnchor(note.anchor) && 'Image: '}
          {note.anchor?.text}
        </button>
      </ActionTooltip>
      {!range && (
        <p className="pane-hint">
          Attached text or image removed or from an earlier version
        </p>
      )}
      <NoteFields
        documentId={note.documentId}
        buffer={buffer}
        change={change}
        editing={editing}
        onEdit={onEdit}
        placeholder={new Date(note.createdAt).toLocaleDateString()}
      />
      {status}
      {busy && <p className="pane-hint">Saving…</p>}
    </>
  );
}

function NewPassageNote({
  anchor,
  onCancel,
  onSaved,
  flush,
}: {
  anchor: NoteAnchor;
  onCancel: () => void;
  onSaved: () => void;
  flush: () => Promise<void>;
}) {
  const key = `schreibtisch.annotation:${anchor.documentId}:${isImageNoteAnchor(anchor) ? anchor.imageId : 'text'}`;
  const [body, setBody] = useState(() => localStorage.getItem(key) ?? '');
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy || !body.trim()) return;
        setBusy(true);
        setError('');
        try {
          await flush();
          await api(`/api/documents/${anchor.documentId}/notes`, noteSchema, {
            method: 'POST',
            body: { id: anchor.id, body, anchor, tagIds },
          });
          localStorage.removeItem(key);
          onSaved();
          onCancel();
        } catch (error) {
          setError(
            error instanceof Error ? error.message : 'Could not save note',
          );
        } finally {
          setBusy(false);
        }
      }}
    >
      <h3>New note</h3>
      <blockquote>
        {isImageNoteAnchor(anchor) && 'Image: '}
        {anchor.text}
      </blockquote>
      <MarkdownEditor
        documentId={anchor.documentId}
        disabled={busy}
        actions={
          <TagPicker
            documentId={anchor.documentId}
            target={{ kind: 'note', id: anchor.id }}
            staged={{ ids: tagIds, onChange: setTagIds }}
            disabled={busy}
          />
        }
        aria-label={
          isImageNoteAnchor(anchor) ? 'Note on image' : 'Note on selected text'
        }
        autoFocus
        value={body}
        onChange={(value) => {
          setBody(value);
          localStorage.setItem(key, value);
        }}
        maxLength={80000}
      />
      {error && (
        <p role="alert" className="field-conflict">
          {error}
        </p>
      )}
      <div className="annotation-actions">
        <Button size="xs" variant="ghost" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
        <Button size="xs" type="submit" disabled={busy || !body.trim()}>
          {busy ? 'Saving…' : 'Save note'}
        </Button>
      </div>
    </form>
  );
}
