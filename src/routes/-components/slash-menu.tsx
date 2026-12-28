import { Popover } from '@base-ui/react/popover';
import { PathApi, PointApi, TextApi, type SlateEditor } from 'platejs';
import { useEditorSelector } from 'platejs/react';
import {
  Fragment,
  useEffect,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import {
  CommandRow,
  commandName,
  matchCommands,
  type AppCommand,
} from '../../components/command-palette';
import { slashOpensCommands } from '../../modules/documents/editor-commands';

type PointRef = ReturnType<SlateEditor['api']['pointRef']>;

/**
 * Where the "/" just typed at the cursor starts a command, or null.
 * Read from the edit, not the key, so on-screen keyboards work too.
 */
export function typedSlash(editor: SlateEditor) {
  const focus = editor.selection?.focus;
  if (
    !focus ||
    !editor.operations.some((operation) =>
      operation.type === 'insert_text'
        ? operation.text === '/' &&
          PathApi.equals(operation.path, focus.path) &&
          operation.offset + 1 === focus.offset
        : // With pending marks (after a formatting command) Slate inserts a node instead of text.
          operation.type === 'insert_node' &&
          TextApi.isText(operation.node) &&
          operation.node.text === '/' &&
          PathApi.equals(
            PathApi.parent(operation.path),
            PathApi.parent(focus.path),
          ),
    ) ||
    !slashOpensCommands(editor, true)
  )
    return null;
  return { path: focus.path, offset: focus.offset - 1 };
}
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
  const query = useEditorSelector(
    (editor) => slashQuery(editor, start.current),
    [start],
  );
  const matches = query === null ? [] : matchCommands(commands, query);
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
              {commandName(matches[active]!)}, {active + 1} of {matches.length}
            </span>
            <div role="listbox" aria-label="Commands">
              {matches.map((command, position) => (
                <Fragment key={command.id}>
                  {/* Search results are ranked, so sections only show before typing. */}
                  {!query && command.group !== matches[position - 1]?.group && (
                    <div className="slash-menu-heading">{command.group}</div>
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
                    <CommandRow
                      command={command}
                      shortcut={shortcuts[command.id]}
                      short
                    />
                  </div>
                </Fragment>
              ))}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
