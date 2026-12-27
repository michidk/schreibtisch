import {
  reviewPresets,
  type reviewModeSchema,
} from '../../modules/documents/document-review';
import type { z } from 'zod';
import { EditorDictation } from './editor-dictation';
import { useEffect, useRef } from 'react';
import { ScrollArea } from '../../components/ui/scroll-area';
import {
  selectionCommands,
  type SelectionCommand,
} from '../../modules/documents/editor-commands';
import { ActionTooltip } from '../../components/action-tooltip';
import {
  useAnnotationsHidden,
  toggleAnnotations,
} from '../../modules/documents/annotation-preferences';
import { IconButton } from '../../components/icon-button';
import { formatSelection } from '../../modules/documents/editor-commands';
import { useEditorSelector, useEditorRef } from 'platejs/react';
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Code,
  CodeXml,
  Link,
  Clapperboard,
  List,
  ListOrdered,
  Quote,
  Undo2,
  Redo2,
  WandSparkles,
  SpellCheck,
  MessageSquare,
  MessageSquareOff,
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '../../components/ui/dropdown-menu';

const blocks = [
  { type: 'p', label: 'Text' },
  { type: 'h1', label: 'Heading 1' },
  { type: 'h2', label: 'Heading 2' },
  { type: 'h3', label: 'Heading 3' },
] as const;
const marks = [
  { key: 'bold', label: 'Bold', icon: Bold },
  { key: 'italic', label: 'Italic', icon: Italic },
  { key: 'underline', label: 'Underline', icon: Underline },
  { key: 'strikethrough', label: 'Strikethrough', icon: Strikethrough },
  { key: 'code', label: 'Inline code', icon: Code },
] as const;
export function EditorToolbar({
  ready,
  onReview,
  reviewActive,
  documentId,
  onLink,
  onEmbed,
  onSelectionCommand,
  aiAvailable,
  chatAvailable,
}: {
  ready: boolean;
  onReview: (mode: z.infer<typeof reviewModeSchema>) => void;
  reviewActive: boolean;
  documentId: string;
  aiAvailable: boolean;
  chatAvailable: boolean;
  onLink: () => void;
  onEmbed: () => void;
  onSelectionCommand: (command: SelectionCommand) => void;
}) {
  const editor = useEditorRef();
  const selection = useRef<ReturnType<typeof editor.api.rangeRef> | null>(null);
  useEffect(
    () => () => {
      selection.current?.unref();
    },
    [],
  );
  const rememberSelection = () => {
    selection.current?.unref();
    selection.current = editor.selection
      ? editor.api.rangeRef(editor.selection)
      : null;
  };
  const annotationsHidden = useAnnotationsHidden();
  const state = useEditorSelector(
    (editor) => ({
      marks: editor.api.marks() ?? {},
      block: editor.api.block()?.[0],
      expanded: editor.api.isExpanded(),
      link: !!editor.api.above({ match: { type: 'a' } }),
    }),
    [],
  );
  return (
    <ScrollArea
      className="editor-toolbar"
      style={{ position: 'sticky', top: 0 }}
      role="toolbar"
      aria-label="Formatting"
      contentStyle={{ minWidth: '100%', width: 'max-content' }}
      contentClassName="editor-toolbar-items"
    >
      <EditorDictation documentId={documentId} disabled={!ready} />
      <DropdownMenu>
        <ActionTooltip
          capability="ai"
          label="Review document"
          description="Check the whole document and accept or decline each suggested edit inline."
        >
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Review document"
                disabled={!ready || !aiAvailable || reviewActive}
              />
            }
          >
            <SpellCheck />
          </DropdownMenuTrigger>
        </ActionTooltip>
        <DropdownMenuContent>
          {reviewPresets.map((preset) => (
            <DropdownMenuItem
              key={preset.id}
              onClick={() => onReview(preset.id)}
            >
              {preset.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <DropdownMenu
        onOpenChange={(open) => {
          if (open && !selection.current) rememberSelection();
        }}
      >
        <ActionTooltip
          label="Selection actions"
          description="Add a note, send text to chat, or rewrite the selected passage."
        >
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Selection actions"
                onPointerDown={rememberSelection}
                disabled={!ready || !state.expanded}
              />
            }
          >
            <WandSparkles />
          </DropdownMenuTrigger>
        </ActionTooltip>
        <DropdownMenuContent>
          {selectionCommands.map((command) => (
            <ActionTooltip
              key={command.id}
              label={command.label}
              capability={command.id === 'note' ? undefined : 'ai'}
            >
              <DropdownMenuItem
                disabled={
                  command.id !== 'note' &&
                  !(command.id === 'chat' ? chatAvailable : aiAvailable)
                }
                onClick={() => {
                  const range = selection.current?.current;
                  if (range) editor.tf.select(range);
                  onSelectionCommand(command.id);
                  selection.current?.unref();
                  selection.current = null;
                }}
              >
                {command.label}
              </DropdownMenuItem>
            </ActionTooltip>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <IconButton
        aria-label={annotationsHidden ? 'Show annotations' : 'Hide annotations'}
        description="On smaller screens, click annotated text to open its note."
        aria-pressed={!annotationsHidden}
        onMouseDown={(event) => event.preventDefault()}
        onClick={toggleAnnotations}
      >
        {annotationsHidden ? <MessageSquareOff /> : <MessageSquare />}
      </IconButton>
      <span className="toolbar-divider" />
      <DropdownMenu>
        <ActionTooltip
          label="Text style"
          description="Change the current paragraph or selected blocks to a heading or body text."
        >
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="sm"
                disabled={!ready}
                onMouseDown={(event) => event.preventDefault()}
                aria-label="Text style"
              />
            }
          >
            {blocks.find((item) => item.type === state.block?.type)?.label ??
              'Text'}
          </DropdownMenuTrigger>
        </ActionTooltip>
        <DropdownMenuContent>
          {blocks.map((block) => (
            <DropdownMenuItem
              key={block.type}
              onClick={() => {
                formatSelection(editor, block.type);
                editor.tf.focus();
              }}
            >
              {block.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <span className="toolbar-divider" />
      {marks.map((mark) => (
        <IconButton
          key={mark.key}
          variant="ghost"
          size="icon-sm"
          disabled={!ready}
          aria-label={mark.label}
          title={mark.label}
          aria-pressed={!!state.marks[mark.key]}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => formatSelection(editor, mark.key)}
        >
          <mark.icon />
        </IconButton>
      ))}
      <IconButton
        variant="ghost"
        size="icon-sm"
        disabled={!ready || (!state.expanded && !state.link)}
        aria-label="Insert or edit link"
        title="Insert or edit link"
        onMouseDown={(event) => event.preventDefault()}
        onClick={onLink}
      >
        <Link />
      </IconButton>
      <IconButton
        disabled={!ready}
        aria-label="Insert embed"
        description="Add a YouTube video or GitHub Gist after the current paragraph."
        onMouseDown={(event) => event.preventDefault()}
        onClick={onEmbed}
      >
        <Clapperboard />
      </IconButton>
      <span className="toolbar-divider" />
      <IconButton
        variant="ghost"
        size="icon-sm"
        disabled={!ready}
        aria-label="Bullet list"
        title="Bullet list"
        aria-pressed={state.block?.listStyleType === 'disc'}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => formatSelection(editor, 'bullets')}
      >
        <List />
      </IconButton>
      <IconButton
        variant="ghost"
        size="icon-sm"
        disabled={!ready}
        aria-label="Numbered list"
        title="Numbered list"
        aria-pressed={state.block?.listStyleType === 'decimal'}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => formatSelection(editor, 'numbered')}
      >
        <ListOrdered />
      </IconButton>
      <IconButton
        variant="ghost"
        size="icon-sm"
        disabled={!ready}
        aria-label="Quote"
        title="Quote"
        aria-pressed={state.block?.type === 'blockquote'}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => formatSelection(editor, 'quote')}
      >
        <Quote />
      </IconButton>
      <IconButton
        variant="ghost"
        size="icon-sm"
        disabled={!ready}
        aria-label="Code block"
        title="Code block"
        aria-pressed={
          state.block?.type === 'code_block' ||
          state.block?.type === 'code_line'
        }
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => formatSelection(editor, 'code-block')}
      >
        <CodeXml />
      </IconButton>
      <span className="toolbar-divider" />
      <IconButton
        variant="ghost"
        size="icon-sm"
        disabled={!ready}
        aria-label="Undo"
        title="Undo"
        description="Undo the latest shared document edit, including agent changes. Requires a connection."
        shortcut="Ctrl/Cmd+Z"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => formatSelection(editor, 'undo')}
      >
        <Undo2 />
      </IconButton>
      <IconButton
        variant="ghost"
        size="icon-sm"
        disabled={!ready}
        aria-label="Redo"
        title="Redo"
        description="Redo the latest undone document edit, including agent changes. Requires a connection."
        shortcut="Ctrl/Cmd+Shift+Z"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => formatSelection(editor, 'redo')}
      >
        <Redo2 />
      </IconButton>
    </ScrollArea>
  );
}
