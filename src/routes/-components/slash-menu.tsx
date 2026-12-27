import { Popover } from '@base-ui/react/popover';
import { PathApi, PointApi, type SlateEditor } from 'platejs';
import { useEditorSelector } from 'platejs/react';
import {
  Fragment,
  useEffect,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { useFormatForDisplay, type Hotkey } from '@tanstack/react-hotkeys';
import {
  Bold,
  Code,
  CodeXml,
  Command,
  Heading1,
  Heading2,
  Heading3,
  Image,
  Italic,
  Link,
  List,
  ListOrdered,
  MessageSquare,
  Pilcrow,
  Quote,
  Redo2,
  Sparkles,
  Strikethrough,
  Underline,
  Undo2,
  type LucideIcon,
} from 'lucide-react';
import type { AppCommand } from '../../components/command-palette';

// Short names and icons for the menu; other commands keep their palette label.
const appearance: Record<string, { icon: LucideIcon; label: string }> = {
  bold: { icon: Bold, label: 'Bold' },
  italic: { icon: Italic, label: 'Italic' },
  underline: { icon: Underline, label: 'Underline' },
  strikethrough: { icon: Strikethrough, label: 'Strikethrough' },
  code: { icon: Code, label: 'Inline code' },
  p: { icon: Pilcrow, label: 'Text' },
  h1: { icon: Heading1, label: 'Heading 1' },
  h2: { icon: Heading2, label: 'Heading 2' },
  h3: { icon: Heading3, label: 'Heading 3' },
  bullets: { icon: List, label: 'Bullet list' },
  numbered: { icon: ListOrdered, label: 'Numbered list' },
  quote: { icon: Quote, label: 'Quote' },
  'code-block': { icon: CodeXml, label: 'Code block' },
  undo: { icon: Undo2, label: 'Undo' },
  redo: { icon: Redo2, label: 'Redo' },
  'add-resource-Links': { icon: Link, label: 'Link' },
  'add-resource-Images': { icon: Image, label: 'Image' },
  write: { icon: Sparkles, label: 'Write with AI' },
  'ask-ai': { icon: MessageSquare, label: 'Ask AI' },
};
const groupLabels: Record<string, string> = { Documents: 'Insert' };

type PointRef = ReturnType<SlateEditor['api']['pointRef']>;

/** Text typed after the "/" at `start`, or null once the cursor has left it. */
export function slashQuery(editor: SlateEditor, start: PointRef['current']) {
  const focus = editor.selection?.focus;
  if (
    !start ||
    !focus ||
    editor.api.isExpanded() ||
    !PathApi.equals(start.path, focus.path) ||
    !PointApi.isAfter(focus, start)
  )
    return null;
  const text = editor.api.string({ anchor: start, focus });
  return text.startsWith('/') ? text.slice(1) : null;
}
export function matchSlashCommands(commands: AppCommand[], query: string) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return commands.filter((command) => {
    const text = [
      command.label,
      appearance[command.id]?.label,
      groupLabels[command.group] ?? command.group,
      ...(command.keywords ?? []),
    ]
      .join(' ')
      .toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** Command suggestions shown at the cursor while a typed "/" is being completed. */
export function SlashMenu({
  editor,
  start,
  commands,
  shortcuts,
  keys,
  onRun,
  onClose,
}: {
  editor: SlateEditor;
  start: PointRef;
  commands: AppCommand[];
  shortcuts: Record<string, string>;
  /** Lets the editor route arrow keys, Enter, and Escape here while focus stays in the text. */
  keys: RefObject<((event: KeyboardEvent) => boolean) | null>;
  onRun: (command: AppCommand) => void;
  onClose: () => void;
}) {
  const format = useFormatForDisplay();
  const query = useEditorSelector(
    (editor) => slashQuery(editor, start.current),
    [start],
  );
  const matches = query === null ? [] : matchSlashCommands(commands, query);
  const [index, setIndex] = useState(0);
  const active = Math.min(index, matches.length - 1);
  useEffect(() => setIndex(0), [query]);
  useEffect(() => {
    if (query === null) onClose();
  }, [query]);
  useEffect(() => {
    document
      .getElementById(`slash-option-${active}`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  keys.current = (event) => {
    if (!matches.length) return false;
    if (event.key === 'ArrowDown') setIndex((active + 1) % matches.length);
    else if (event.key === 'ArrowUp')
      setIndex((active - 1 + matches.length) % matches.length);
    else if (event.key === 'Enter' || event.key === 'Tab')
      onRun(matches[active]!);
    else if (event.key === 'Escape') onClose();
    else return false;
    return true;
  };
  useEffect(
    () => () => {
      keys.current = null;
    },
    [keys],
  );
  if (!matches.length) return null;
  return (
    <Popover.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Popover.Portal>
        <Popover.Positioner
          anchor={{
            getBoundingClientRect: () =>
              (start.current &&
                editor.api
                  .toDOMRange({ anchor: start.current, focus: start.current })
                  ?.getBoundingClientRect()) ||
              new DOMRect(),
          }}
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={8}
          className="z-50"
        >
          <Popover.Popup
            className="selection-menu slash-menu origin-(--transform-origin) duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 motion-reduce:animate-none"
            initialFocus={false}
            finalFocus={false}
            aria-label="Commands"
          >
            <span className="sr-only" role="status">
              {appearance[matches[active]!.id]?.label ?? matches[active]!.label}
              , {active + 1} of {matches.length}
            </span>
            <div role="listbox" aria-label="Commands">
              {matches.map((command, position) => {
                const Icon = appearance[command.id]?.icon ?? Command;
                return (
                  <Fragment key={command.id}>
                    {command.group !== matches[position - 1]?.group && (
                      <div className="slash-menu-heading">
                        {groupLabels[command.group] ?? command.group}
                      </div>
                    )}
                    <div
                      id={`slash-option-${position}`}
                      role="option"
                      aria-selected={position === active}
                      data-highlighted={position === active ? '' : undefined}
                      onPointerMove={() => setIndex(position)}
                      // Keep the cursor in the document.
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => onRun(command)}
                    >
                      <span className="slash-menu-icon" aria-hidden="true">
                        <Icon size={15} />
                      </span>
                      <span className="slash-menu-label">
                        {appearance[command.id]?.label ?? command.label}
                      </span>
                      {shortcuts[command.id] && (
                        <kbd>{format(shortcuts[command.id] as Hotkey)}</kbd>
                      )}
                    </div>
                  </Fragment>
                );
              })}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
