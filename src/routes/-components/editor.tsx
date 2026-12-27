import { Check, X } from 'lucide-react';
import { IconButton } from '../../components/icon-button';
import { ActionTooltip } from '../../components/action-tooltip';
import {
  createTemporaryHighlight,
  scrollToTextHighlight,
  type TextHighlight,
} from '../../modules/documents/text-highlight';
import { Button } from '../../components/ui/button';
import { useDocumentReview } from './use-document-review';
import { ProposedChangesDialog } from './proposed-changes-dialog';
import type { Proposal } from '../../modules/documents/document-review';
import {
  appendResource,
  type NewDocumentResource,
} from '../../modules/documents/append-resource';
import { ResourceObserver } from './resource-observer';
import { CodeBlock, CodeLine, CodeSyntaxLeaf } from './code-block';
import { codeBlockOptions } from '../../modules/documents/code-blocks';
import type { DocumentResourceIndex } from '../../modules/documents/resources';
import { DocumentStatistics } from './document-statistics';
import { AnnotatedContent, noteDecorations } from './annotated-content';
import type { Note } from '../../lib/api';
import {
  resolveNoteAnchor,
  captureImageNote,
  resolveNoteImage,
  isImageNoteAnchor,
} from '../../modules/documents/note-anchor';
import type { NoteAnchor } from '../../modules/documents/note-anchor';
import { ScrollArea } from '../../components/ui/scroll-area';
import { EditorSkeleton } from '../../components/writing-skeleton';
import { PathApi, type SlateEditor } from 'platejs';
import {
  trackChatEditorContext,
  type ChatEditorContext,
} from '../../modules/documents/chat-context';
import {
  formatSelection,
  historyShortcut,
  insertDocumentTable,
  slashOpensCommands,
  type EditorCommand,
} from '../../modules/documents/editor-commands';
import type { SelectionActionHandle } from './selection-actions';
import { EditorToolbar } from './editor-toolbar';
import { LinkDialog } from './link-dialog';
import { WriteWithAI } from './write-with-ai';
import { SlashMenu } from './slash-menu';
import type { AppCommand } from '../../components/command-palette';
import type { KeyboardEvent } from 'react';
import { EmbedDialog } from './embed-dialog';
import { EmbedBlock } from './embed-block';
import {
  insertDocumentEmbed,
  mediaEmbedConfiguration,
} from '../../modules/documents/embeds';
import { captureLink } from '../../modules/documents/links';
import { createContext, useContext } from 'react';
import { ImageActions } from './image-actions';
import {
  captureChatPassage,
  type ChatPassage,
} from '../../modules/documents/chat-passage';
import {
  reviewActionDecoration,
  refinementDecorations,
} from '../../modules/documents/refinement-diff';
import { SelectionActions } from './selection-actions';
import { writingCopilot } from '../../modules/documents/completion';
import {
  prepareClipboardHTML,
  parseImageHTML,
} from '../../modules/documents/clipboard';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Plate,
  PlateContent,
  PlateElement,
  PlateLeaf,
  type PlateLeafProps,
  usePlateEditor,
  useElement,
  usePluginOption,
  type PlateElementProps,
} from 'platejs/react';
import {
  BasicBlocksPlugin,
  BasicMarksPlugin,
  BoldPlugin,
  ItalicPlugin,
  UnderlinePlugin,
} from '@platejs/basic-nodes/react';
import { LinkPlugin } from '@platejs/link/react';
import { CodeBlockPlugin } from '@platejs/code-block/react';
import { ImagePlugin, MediaEmbedPlugin } from '@platejs/media/react';
import { ListPlugin } from '@platejs/list/react';
import { TablePlugin } from '@platejs/table/react';
import { documentMarkdownPlugin } from '../../modules/documents/schema';
import { YjsPlugin } from '@platejs/yjs/react';
import { openSession, sessionPlugin } from '../../platform/editor-session';
import { CopilotPlugin } from '@platejs/ai/react';
import { z } from 'zod';
import * as Y from 'yjs';
import { api, noteSchema } from '../../lib/api';

export type EditorHandle = {
  highlightText: (highlight: TextHighlight) => void;
  getChatContext: () => ChatEditorContext | undefined;
  reviewDocument: (mode: 'corrections' | 'clarity' | 'style') => void;
  proposeChanges: (proposal: Proposal) => void;
  flush: () => Promise<void>;
  prepareCommand: () => { selection: boolean; link: boolean };
  /** '/' types the slash that opened the command menu. */
  executeCommand: (command: EditorCommand | '/') => void;
  attachNote: (id: string) => Promise<void>;
  revealNote: (id: string) => void;
  appendResource: (resource: NewDocumentResource, atCursor?: boolean) => void;
  revealResource: (path: number[], image: boolean) => void;
};
function GhostText() {
  const element = useElement();
  const suggested = usePluginOption(
    CopilotPlugin,
    'isSuggested',
    String(element.id),
  );
  const text = usePluginOption(CopilotPlugin, 'suggestionText');
  return suggested ? (
    <span contentEditable={false} className="ghost-text" aria-hidden="true">
      {text}
    </span>
  ) : null;
}
function Paragraph(props: PlateElementProps) {
  return (
    <PlateElement {...props} as="p">
      {props.children}
      <GhostText />
    </PlateElement>
  );
}
function BoldLeaf(props: PlateLeafProps) {
  return <PlateLeaf {...props} as="strong" />;
}
function ItalicLeaf(props: PlateLeafProps) {
  return <PlateLeaf {...props} as="em" />;
}
function CodeLeaf(props: PlateLeafProps) {
  return <PlateLeaf {...props} as="code" />;
}
function UnderlineLeaf(props: PlateLeafProps) {
  return <PlateLeaf {...props} as="u" />;
}
function StrikeLeaf(props: PlateLeafProps) {
  return <PlateLeaf {...props} as="s" />;
}
function LinkElement(props: PlateElementProps) {
  const url = String(props.element.url ?? '');
  return (
    <PlateElement
      {...props}
      as="a"
      attributes={{
        ...props.attributes,
        href: /^(https?:|mailto:|\/|#)/i.test(url) ? url : undefined,
      }}
    />
  );
}
function Heading(props: PlateElementProps) {
  return (
    <PlateElement
      {...props}
      as={
        props.element.type === 'h1'
          ? 'h1'
          : props.element.type === 'h2'
            ? 'h2'
            : props.element.type === 'h3'
              ? 'h3'
              : props.element.type === 'h4'
                ? 'h4'
                : props.element.type === 'h5'
                  ? 'h5'
                  : 'h6'
      }
    >
      {props.children}
      <GhostText />
    </PlateElement>
  );
}
const ImageDocumentContext = createContext<{
  documentId: string;
  generation: number;
  notes: Note[];
  addNote: (element: PlateElementProps['element']) => void;
} | null>(null);
function ImageBlock(props: PlateElementProps) {
  const context = useContext(ImageDocumentContext);
  const [failedURL, setFailedURL] = useState<string | null>(null);
  const url = String(props.element.url ?? '');
  return (
    <PlateElement {...props}>
      <div contentEditable={false}>
        <ImageActions
          editor={props.editor}
          element={props.element}
          documentId={context?.documentId ?? ''}
          onAddNote={context ? () => context.addNote(props.element) : undefined}
          notes={context?.notes.filter(
            (note) =>
              !note.archived &&
              note.anchor &&
              isImageNoteAnchor(note.anchor) &&
              note.anchor.imageId === props.element.id &&
              note.anchor.documentId === context.documentId &&
              note.anchor.generation === context.generation,
          )}
        >
          {failedURL === url ? (
            <div className="image-unavailable">
              <span>Image could not be loaded.</span>
              <button type="button" onClick={() => setFailedURL(null)}>
                Retry
              </button>
            </div>
          ) : (
            <img
              src={url}
              alt={String(props.element.alt ?? 'Illustration')}
              referrerPolicy="no-referrer"
              onError={() => setFailedURL(url)}
            />
          )}
        </ImageActions>
      </div>
      {props.children}
    </PlateElement>
  );
}
function Blockquote(props: PlateElementProps) {
  return (
    <PlateElement {...props} as="blockquote">
      {props.children}
      <GhostText />
    </PlateElement>
  );
}
function Table(props: PlateElementProps) {
  return (
    <PlateElement {...props} as="table">
      <tbody>{props.children}</tbody>
    </PlateElement>
  );
}
function TableRow(props: PlateElementProps) {
  return <PlateElement {...props} as="tr" />;
}
function TableCell(props: PlateElementProps) {
  return (
    <PlateElement {...props} as={props.element.type === 'th' ? 'th' : 'td'} />
  );
}
export function Editor({
  documentId,
  generation,
  aiAvailable,
  completionAvailable,
  chatAvailable,
  onReady,
  onResources,
  onAddToChat,
  onSlash,
  slashCommands,
  shortcuts,
  notes,
  onNotesChanged,
  onAnnotationOpen,
  onStatus,
  onConnectionChange,
  onError,
}: {
  documentId: string;
  generation: number;
  aiAvailable: boolean;
  completionAvailable: boolean;
  chatAvailable: boolean;
  onReady: (handle: EditorHandle) => void;
  onResources: (value: DocumentResourceIndex) => void;
  onAddToChat: (passage: ChatPassage) => void;
  /** Opens the command palette for a "/" typed over selected text. */
  onSlash: () => void;
  /** Offered at the cursor after a "/" typed without a selection. */
  slashCommands: AppCommand[];
  shortcuts: Record<string, string>;
  notes: Note[];
  onNotesChanged: () => void;
  onAnnotationOpen: () => void;
  onStatus: (status: string) => void;
  onConnectionChange: (connected: boolean) => void;
  onError: (message: string) => void;
}) {
  const selectionActions = useRef<SelectionActionHandle>(null);
  const commandRange = useRef<ReturnType<
    SlateEditor['api']['rangeRef']
  > | null>(null);
  const doc = useMemo(() => new Y.Doc(), []);
  const origin = useMemo(() => Symbol('human'), []);
  const [ready, setReady] = useState(false);
  const [writing, setWriting] = useState(false);
  const [slashStart, setSlashStart] = useState<ReturnType<
    SlateEditor['api']['pointRef']
  > | null>(null);
  const slashKeys = useRef<((event: KeyboardEvent) => boolean) | null>(null);
  const closeSlash = () => {
    slashStart?.unref();
    setSlashStart(null);
  };
  const notesRef = useRef(notes);
  notesRef.current = notes;
  const flushDocument = useRef<() => Promise<void>>(async () => {
    throw new Error('Wait for the document to connect.');
  });
  const [noteDraft, setNoteDraft] = useState<NoteAnchor | null>(null);
  const lifecycle = useRef<{
    dispose: () => void;
    timer?: ReturnType<typeof setTimeout>;
  } | null>(null);
  const callbacks = useRef({
    onReady,
    onStatus,
    onConnectionChange,
    onError,
    completionAvailable,
  });
  callbacks.current = {
    onReady,
    onStatus,
    onConnectionChange,
    onError,
    completionAvailable,
  };
  const uploadImage = async (source: string, name = 'Pasted image') => {
    const result = await api(
      `/api/documents/${documentId}/images`,
      z.object({ url: z.string() }),
      {
        method: 'POST',
        body: { source, name },
      },
    );
    return result.url;
  };
  const editor = usePlateEditor({
    plugins: [
      BasicBlocksPlugin,
      // Mark shortcuts come from the user's shortcut settings instead.
      BasicMarksPlugin.extendPlugin(BoldPlugin, { shortcuts: { toggle: null } })
        .extendPlugin(ItalicPlugin, { shortcuts: { toggle: null } })
        .extendPlugin(UnderlinePlugin, { shortcuts: { toggle: null } }),
      LinkPlugin,
      ListPlugin,
      TablePlugin,
      CodeBlockPlugin.configure({ options: codeBlockOptions }),
      ImagePlugin.configure({
        parsers: { html: { deserializer: { parse: parseImageHTML } } },
        options: {
          uploadImage: async (source) => {
            try {
              if (typeof source !== 'string')
                throw new Error('Unsupported clipboard image');
              return await uploadImage(source);
            } catch (error) {
              callbacks.current.onError(
                error instanceof Error
                  ? error.message
                  : 'Could not save pasted image',
              );
              return source;
            }
          },
        },
      }),
      MediaEmbedPlugin.configure(mediaEmbedConfiguration),
      documentMarkdownPlugin,
      sessionPlugin(doc, origin, documentId, generation),
      writingCopilot({
        endpoint: `/api/documents/${documentId}/completion`,
        enabled: () => callbacks.current.completionAvailable,
        onError: (message) => callbacks.current.onError(message),
      }),
    ],
    skipInitialization: true,
    override: {
      components: {
        p: Paragraph,
        bold: BoldLeaf,
        italic: ItalicLeaf,
        underline: UnderlineLeaf,
        code: CodeLeaf,
        strikethrough: StrikeLeaf,
        a: LinkElement,
        h1: Heading,
        h2: Heading,
        h3: Heading,
        h4: Heading,
        h5: Heading,
        h6: Heading,
        blockquote: Blockquote,
        img: ImageBlock,
        media_embed: EmbedBlock,
        code_block: CodeBlock,
        code_line: CodeLine,
        code_syntax: CodeSyntaxLeaf,
        table: Table,
        tr: TableRow,
        td: TableCell,
        th: TableCell,
      },
    },
  });
  const documentReview = useDocumentReview(
    editor,
    documentId,
    onError,
    onAnnotationOpen,
  );
  const reviewRef = useRef(documentReview);
  const [highlightCount, setHighlightCount] = useState(0);
  const highlightFrame = useRef<number | null>(null);
  const highlights = useMemo(
    () =>
      createTemporaryHighlight(editor, {
        documentId,
        generation,
        onChange: setHighlightCount,
      }),
    [editor, documentId, generation],
  );
  useEffect(
    () => () => {
      if (highlightFrame.current !== null)
        cancelAnimationFrame(highlightFrame.current);
      highlights.dispose();
    },
    [highlights],
  );
  useEffect(() => {
    if (!highlightCount) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') highlights.clear();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [highlightCount, highlights]);
  const chatContext = useMemo(
    () => trackChatEditorContext(editor, documentId, generation),
    [editor, documentId, generation],
  );
  reviewRef.current = documentReview;
  useEffect(() => {
    const scheduleDispose = () => {
      if (lifecycle.current)
        lifecycle.current.timer = setTimeout(() => {
          lifecycle.current?.dispose();
          lifecycle.current = null;
        }, 0);
    };
    if (lifecycle.current) {
      clearTimeout(lifecycle.current.timer);
      return scheduleDispose;
    }
    let disposed = false;
    const session = openSession({
      editor,
      doc,
      origin,
      documentId,
      generation,
      callbacks: {
        onStatus: (status) => callbacks.current.onStatus(status),
        onConnectionChange: (connected) =>
          callbacks.current.onConnectionChange(connected),
        onError: (message) => callbacks.current.onError(message),
      },
    });
    const flush = session.flush;
    void session.ready
      .then(() => {
        if (disposed) return;
        flushDocument.current = flush;
        setReady(true);
        callbacks.current.onReady({
          highlightText: (highlight) => {
            try {
              const range = highlights.show(highlight);
              if (highlightFrame.current !== null)
                cancelAnimationFrame(highlightFrame.current);
              highlightFrame.current = requestAnimationFrame(() => {
                highlightFrame.current = null;
                try {
                  scrollToTextHighlight(
                    editor,
                    range,
                    window.matchMedia('(prefers-reduced-motion: reduce)')
                      .matches,
                  );
                } catch {
                  highlights.clear();
                  callbacks.current.onError(
                    'The highlighted text moved. Ask the chat to locate it again.',
                  );
                }
              });
            } catch (error) {
              callbacks.current.onError(
                error instanceof Error
                  ? error.message
                  : 'Could not highlight this passage.',
              );
            }
          },
          getChatContext: chatContext.capture,
          reviewDocument: (mode) => {
            void reviewRef.current.start(mode);
          },
          proposeChanges: (proposal) => reviewRef.current.propose(proposal),
          appendResource: (resource, atCursor) =>
            appendResource(editor, resource, atCursor),
          revealResource: (path, image) => {
            const node = editor.api.node(path)?.[0];
            if (!node) return;
            const element = editor.api.toDOMNode(node);
            element?.scrollIntoView({ block: 'center', behavior: 'instant' });
            if (image)
              element
                ?.querySelector<HTMLButtonElement>('.image-alt-toggle')
                ?.click();
            else {
              editor.tf.select(path);
              editor.tf.focus();
            }
          },
          attachNote: async (id) => {
            const note = notesRef.current.find((note) => note.id === id);
            if (!note || !editor.selection || !editor.api.isExpanded())
              throw new Error('Select text in the document first.');
            const anchor = captureChatPassage(
              editor,
              documentId,
              generation,
              editor.selection,
            );
            await flush();
            await api(
              `/api/documents/${documentId}/notes/${id}/attachment`,
              noteSchema,
              { method: 'PUT', body: { revision: note.revision, anchor } },
            );
          },
          revealNote: (id) => {
            const note = notesRef.current.find((note) => note.id === id);
            const range = note?.anchor
              ? resolveNoteAnchor(editor, note.anchor, documentId, generation)
              : null;
            if (!range) {
              callbacks.current.onError(
                'The attached text or image no longer exists in this document version.',
              );
              return;
            }
            const image = note?.anchor
              ? resolveNoteImage(editor, note.anchor, documentId, generation)
              : undefined;
            const element = image
              ? editor.api.toDOMNode(image[0])
              : editor.api.toDOMRange(range)?.startContainer.parentElement;
            editor.tf.select(range);
            editor.tf.focus();
            element?.dispatchEvent(
              new CustomEvent('schreibtisch:reveal-annotation', {
                bubbles: true,
                detail: id,
              }),
            );
            element?.scrollIntoView({ block: 'center', behavior: 'smooth' });
          },
          flush,
          prepareCommand: () => {
            commandRange.current?.unref();
            commandRange.current = editor.selection
              ? editor.api.rangeRef(editor.selection, { affinity: 'inward' })
              : null;
            return {
              selection: !!editor.selection && editor.api.isExpanded(),
              link: !!editor.api.above({ match: { type: 'a' } }),
            };
          },
          executeCommand: (command) => {
            const saved = commandRange.current;
            const range = saved?.unref();
            commandRange.current = null;
            if (saved && !range) {
              callbacks.current.onError(
                'The selected passage was removed. Select it again.',
              );
              return;
            }
            if (range) editor.tf.select(range);
            if (command === '/') {
              editor.tf.insertText('/');
              editor.tf.focus();
              return;
            }
            if (command === 'write') {
              if (!editor.selection) {
                callbacks.current.onError(
                  'Place the cursor in the document first.',
                );
                return;
              }
              // Keep selected text; the new text goes after it.
              editor.tf.collapse({ edge: 'end' });
              setWriting(true);
              return;
            }
            if (command === 'embed') {
              openEmbed();
              return;
            }
            if (command === 'table') {
              insertDocumentTable(editor);
              editor.tf.focus();
              return;
            }
            if (command === 'link') {
              openLink();
              return;
            }
            if (
              command === 'alternatives' ||
              command === 'prompt' ||
              command === 'note' ||
              command === 'chat'
            ) {
              selectionActions.current?.run(command);
              return;
            }
            formatSelection(editor, command);
            editor.tf.focus();
          },
        });
      })
      .catch((error) => callbacks.current.onError(error.message));
    lifecycle.current = {
      dispose: () => {
        chatContext.dispose();
        commandRange.current?.unref();
        commandRange.current = null;
        editor.getApi(CopilotPlugin).copilot.stop();
        disposed = true;
        session.dispose();
      },
    };
    return scheduleDispose;
  }, [chatContext, doc, documentId, editor, generation, highlights, origin]);
  const [linkPassage, setLinkPassage] =
    useState<ReturnType<typeof captureLink>>(null);
  useEffect(
    () => () => {
      linkPassage?.range.unref();
    },
    [linkPassage],
  );
  const openLink = () => {
    const passage = captureLink(editor);
    if (!passage) {
      onError('Select some text or place the cursor in a link first.');
      return;
    }
    setLinkPassage(passage);
  };
  const [embedOpen, setEmbedOpen] = useState(false);
  const embedRange = useRef<ReturnType<typeof editor.api.rangeRef> | null>(
    null,
  );
  useEffect(
    () => () => {
      embedRange.current?.unref();
    },
    [],
  );
  const closeEmbed = () => {
    const range = embedRange.current?.unref();
    embedRange.current = null;
    setEmbedOpen(false);
    if (range) editor.tf.select(range);
    editor.tf.focus();
  };
  const openEmbed = () => {
    embedRange.current?.unref();
    embedRange.current = editor.selection
      ? editor.api.rangeRef(editor.selection)
      : null;
    setEmbedOpen(true);
  };
  return (
    <ImageDocumentContext.Provider
      value={{
        documentId,
        generation,
        notes,
        addNote: (element) => {
          try {
            const path = editor.api.findPath(element);
            if (!path) throw new Error('This image no longer exists.');
            setNoteDraft(
              captureImageNote(editor, documentId, generation, path),
            );
            onAnnotationOpen();
          } catch (error) {
            onError(
              error instanceof Error
                ? error.message
                : 'Could not attach a note',
            );
          }
        },
      }}
    >
      {!ready && <EditorSkeleton />}
      <Plate
        editor={editor}
        onSelectionChange={({ selection }) => {
          chatContext.rememberSelection(selection);
        }}
        onValueChange={() => {
          documentReview.changed();
          // Detected from the edit, not the key, so on-screen keyboards work too.
          const typed = editor.operations.find(
            (operation) =>
              operation.type === 'insert_text' && operation.text === '/',
          );
          const focus = editor.selection?.focus;
          if (
            typed?.type === 'insert_text' &&
            focus &&
            PathApi.equals(typed.path, focus.path) &&
            typed.offset + 1 === focus.offset &&
            slashOpensCommands(editor, true)
          ) {
            slashStart?.unref();
            setSlashStart(
              editor.api.pointRef(
                { path: typed.path, offset: typed.offset },
                { affinity: 'backward' },
              ),
            );
          }
          if (
            !ready ||
            !callbacks.current.completionAvailable ||
            !editor.api.isFocused()
          )
            return;
          const copilot = editor.getApi(CopilotPlugin).copilot;
          if (!editor.getOptions(CopilotPlugin).suggestionText)
            void copilot.triggerSuggestion();
        }}
      >
        {highlightCount > 0 && (
          <div className="document-highlight-status">
            <span role="status">
              {highlightCount === 1
                ? '1 passage highlighted'
                : `${highlightCount} passages highlighted`}{' '}
              · clears after 10 seconds
            </span>
            <ActionTooltip
              label="Clear temporary highlights"
              description="Remove the highlighting now without changing your document or cursor."
              shortcut="Esc"
            >
              <Button size="sm" variant="ghost" onClick={highlights.clear}>
                Clear highlights
              </Button>
            </ActionTooltip>
          </div>
        )}
        <ScrollArea
          className="editor-area"
          hidden={!ready}
          contentStyle={{ minWidth: 0, width: '100%' }}
        >
          <EditorToolbar
            onReview={(mode) => {
              void documentReview.start(mode);
            }}
            reviewActive={
              documentReview.busy || documentReview.suggestions.length > 0
            }
            documentId={documentId}
            aiAvailable={aiAvailable}
            chatAvailable={chatAvailable}
            ready={ready}
            onLink={openLink}
            onEmbed={openEmbed}
            onSelectionCommand={(command) =>
              selectionActions.current?.run(command)
            }
          />
          {(documentReview.busy ||
            documentReview.message ||
            documentReview.suggestions.length > 0) && (
            <div className="document-review-status">
              <span role="status">
                {documentReview.suggestions.length
                  ? `${documentReview.suggestions.length} suggestions to review`
                  : documentReview.message}
              </span>
              <Button size="xs" variant="ghost" onClick={documentReview.clear}>
                {documentReview.busy
                  ? 'Cancel'
                  : documentReview.suggestions.length
                    ? 'Decline all'
                    : 'Dismiss'}
              </Button>
            </div>
          )}
          <ProposedChangesDialog
            open={documentReview.open}
            suggestions={documentReview.suggestions}
            isStale={documentReview.isStale}
            onAccept={documentReview.accept}
            onDiscard={documentReview.discard}
            onAcceptAll={documentReview.acceptAll}
            onDiscardAll={documentReview.clear}
            onClose={documentReview.clear}
          />
          <SelectionActions
            actionRef={selectionActions}
            editor={editor}
            documentId={documentId}
            enabled={ready}
            aiEnabled={aiAvailable}
            chatEnabled={chatAvailable}
            onLink={openLink}
            onError={onError}
            onReviewOpen={onAnnotationOpen}
            onAddNote={(range) => {
              onAnnotationOpen();
              try {
                setNoteDraft(
                  captureChatPassage(editor, documentId, generation, range),
                );
              } catch (error) {
                onError(
                  error instanceof Error
                    ? error.message
                    : 'Could not attach a note',
                );
              }
            }}
            onAddToChat={(range) => {
              try {
                onAddToChat(
                  captureChatPassage(editor, documentId, generation, range),
                );
              } catch (error) {
                onError(
                  error instanceof Error
                    ? error.message
                    : 'Could not reference this passage',
                );
              }
            }}
          >
            {(preview, review) => (
              <AnnotatedContent
                editor={editor}
                documentId={documentId}
                generation={generation}
                notes={notes}
                draft={noteDraft}
                onCancelDraft={() => setNoteDraft(null)}
                onSaved={onNotesChanged}
                flush={() => flushDocument.current()}
                review={review}
                reviews={documentReview.open ? [] : documentReview.annotations}
              >
                {(anchoredNotes) => (
                  <PlateContent
                    decorate={({ entry }) => [
                      ...highlights.decorations(entry),
                      ...refinementDecorations(editor, entry, preview),
                      ...documentReview.suggestions.flatMap((suggestion) =>
                        [
                          ...refinementDecorations(editor, entry, suggestion),
                          ...reviewActionDecoration(editor, entry, suggestion),
                        ].map((decoration) => ({
                          ...decoration,
                          noteId: suggestion.id,
                        })),
                      ),
                      ...noteDecorations(entry, anchoredNotes),
                    ]}
                    renderLeaf={({ attributes, children, leaf }) => (
                      <span
                        {...attributes}
                        className={
                          typeof leaf.noteId === 'string'
                            ? 'note-highlight'
                            : undefined
                        }
                        style={
                          typeof leaf.noteId === 'string'
                            ? {
                                background:
                                  typeof leaf.noteBackground === 'string'
                                    ? leaf.noteBackground
                                    : undefined,
                                borderBottomColor:
                                  typeof leaf.noteColor === 'string'
                                    ? leaf.noteColor
                                    : undefined,
                              }
                            : undefined
                        }
                        data-note-id={
                          typeof leaf.noteId === 'string'
                            ? leaf.noteId
                            : undefined
                        }
                        onClick={() => {
                          if (typeof leaf.noteId === 'string') {
                            const card = window.document.querySelector(
                              `[data-annotation-id="${CSS.escape(leaf.noteId)}"]`,
                            );
                            card?.scrollIntoView({
                              block: 'nearest',
                              behavior: 'smooth',
                            });
                          }
                        }}
                      >
                        {typeof leaf.revisionBefore === 'string' && (
                          <ins
                            contentEditable={false}
                            className="revision-added"
                          >
                            {leaf.revisionBefore}
                          </ins>
                        )}
                        <span
                          className={
                            [
                              leaf.revisionRemoved ? 'revision-removed' : '',
                              leaf.chatHighlight ? 'chat-text-highlight' : '',
                            ]
                              .filter(Boolean)
                              .join(' ') || undefined
                          }
                          data-chat-highlight={
                            leaf.chatHighlight ? '' : undefined
                          }
                        >
                          {children}
                        </span>
                        {typeof leaf.revisionAfter === 'string' && (
                          <ins
                            contentEditable={false}
                            className="revision-added"
                          >
                            {leaf.revisionAfter}
                          </ins>
                        )}
                        {typeof leaf.reviewActionId === 'string' && (
                          <span
                            contentEditable={false}
                            className="inline-review-actions"
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={(event) => event.stopPropagation()}
                          >
                            <IconButton
                              size="icon-xs"
                              aria-label="Accept suggested edit"
                              onClick={() => {
                                if (typeof leaf.reviewActionId === 'string')
                                  documentReview.accept(leaf.reviewActionId);
                              }}
                            >
                              <Check />
                            </IconButton>
                            <IconButton
                              size="icon-xs"
                              aria-label="Discard suggested edit"
                              onClick={() => {
                                if (typeof leaf.reviewActionId === 'string')
                                  documentReview.discard(leaf.reviewActionId);
                              }}
                            >
                              <X />
                            </IconButton>
                          </span>
                        )}
                      </span>
                    )}
                    className="document-content"
                    onKeyDownCapture={(event) => {
                      const action = historyShortcut({
                        ...event,
                        isComposing: event.nativeEvent.isComposing,
                      });
                      if (action) {
                        event.preventDefault();
                        event.stopPropagation();
                        formatSelection(editor, action);
                        return;
                      }
                      if (!slashKeys.current?.(event)) return;
                      event.preventDefault();
                      event.stopPropagation();
                    }}
                    // shortcut: needs keydown to report "/", which some Android keyboards do not; there it replaces the selection with a slash. Upgrade to beforeinput if that matters.
                    onKeyDown={(event) => {
                      if (
                        event.key !== '/' ||
                        event.ctrlKey ||
                        event.metaKey ||
                        event.altKey ||
                        event.nativeEvent.isComposing ||
                        !editor.api.isExpanded() ||
                        !slashOpensCommands(editor)
                      )
                        return;
                      event.preventDefault();
                      onSlash();
                    }}
                    onPaste={(event) => {
                      const html = event.clipboardData.getData('text/html');
                      if (
                        !html ||
                        event.clipboardData.getData(
                          'application/x-slate-fragment',
                        )
                      )
                        return;
                      const parsed = new DOMParser().parseFromString(
                        html,
                        'text/html',
                      );
                      const transfer = new DataTransfer();
                      transfer.setData(
                        'text/html',
                        prepareClipboardHTML(html, parsed),
                      );
                      transfer.setData(
                        'text/plain',
                        event.clipboardData.getData('text/plain'),
                      );
                      event.preventDefault();
                      editor.tf.insertData(transfer);
                      const sources = [
                        ...new Set(
                          [...parsed.querySelectorAll('img')]
                            .map((image) => image.getAttribute('src'))
                            .filter(
                              (url): url is string =>
                                !!url && /^(https?:|data:image\/)/i.test(url),
                            ),
                        ),
                      ];
                      for (const source of sources) {
                        void uploadImage(source)
                          .then((url) => {
                            if (!lifecycle.current) return;
                            const matches = [
                              ...editor.api.nodes({
                                at: [],
                                match: (node) =>
                                  node.type === 'img' && node.url === source,
                              }),
                            ];
                            for (const [, path] of matches)
                              editor.tf.setNodes({ url }, { at: path });
                          })
                          .catch((error) =>
                            callbacks.current.onError(
                              `Could not save a pasted image: ${error instanceof Error ? error.message : 'Image unavailable'}. The original image link was kept.`,
                            ),
                          );
                      }
                      return true;
                    }}
                    placeholder="Start writing…"
                    spellCheck={true}
                    autoCorrect="on"
                    autoCapitalize="sentences"
                    readOnly={!ready}
                    aria-label="Document content"
                  />
                )}
              </AnnotatedContent>
            )}
          </SelectionActions>
          {slashStart && (
            <SlashMenu
              editor={editor}
              start={slashStart}
              commands={slashCommands}
              shortcuts={shortcuts}
              keys={slashKeys}
              onClose={closeSlash}
              onRun={(command) => {
                if (slashStart.current && editor.selection)
                  editor.tf.delete({
                    at: {
                      anchor: slashStart.current,
                      focus: editor.selection.focus,
                    },
                  });
                closeSlash();
                commandRange.current?.unref();
                commandRange.current = editor.selection
                  ? editor.api.rangeRef(editor.selection, {
                      affinity: 'inward',
                    })
                  : null;
                command.run();
              }}
            />
          )}
          {writing && (
            <WriteWithAI
              editor={editor}
              documentId={documentId}
              onClose={() => {
                setWriting(false);
                editor.tf.focus();
              }}
            />
          )}
          {embedOpen && (
            <EmbedDialog
              onClose={closeEmbed}
              onInsert={(url) => {
                if (embedRange.current && !embedRange.current.current)
                  throw new Error(
                    'The insertion point was removed. Close this dialog and choose another paragraph.',
                  );
                const range = embedRange.current?.unref();
                embedRange.current = null;
                if (range) editor.tf.select(range);
                insertDocumentEmbed(editor, url);
                setEmbedOpen(false);
                editor.tf.focus();
              }}
            />
          )}
          {linkPassage && (
            <LinkDialog
              editor={editor}
              passage={linkPassage}
              onClose={() => {
                setLinkPassage(null);
                editor.tf.focus();
              }}
            />
          )}
        </ScrollArea>
        {ready && (
          <ResourceObserver
            documentId={documentId}
            generation={generation}
            onChange={onResources}
          />
        )}
        {ready && <DocumentStatistics />}
      </Plate>
    </ImageDocumentContext.Provider>
  );
}
