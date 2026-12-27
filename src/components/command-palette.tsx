import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { useFormatForDisplay, type Hotkey } from '@tanstack/react-hotkeys';
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from './ui/command';
import { defaultFilter } from 'cmdk';
import {
  Bold,
  Clapperboard,
  Code,
  CodeXml,
  Command as CommandIcon,
  FileText,
  Folder,
  Heading1,
  Heading2,
  Heading3,
  Image,
  Italic,
  Link,
  List,
  ListOrdered,
  MessageSquare,
  PanelLeft,
  Pilcrow,
  Quote,
  Redo2,
  Settings,
  Sparkles,
  StickyNote,
  Strikethrough,
  Table,
  Underline,
  Undo2,
  type LucideIcon,
} from 'lucide-react';
export type AppCommand = {
  id: string;
  label: string;
  /** A user-defined name the command acts on, shown as a badge after the label. */
  subject?: string;
  group: string;
  keywords?: string[];
  disabled?: boolean;
  run: () => void;
};
// Icons and compact names per command id; the palette and the "/" menu share them.
const appearance: Record<string, { icon: LucideIcon; short?: string }> = {
  bold: { icon: Bold, short: 'Bold' },
  italic: { icon: Italic, short: 'Italic' },
  underline: { icon: Underline, short: 'Underline' },
  strikethrough: { icon: Strikethrough, short: 'Strikethrough' },
  code: { icon: Code, short: 'Inline code' },
  p: { icon: Pilcrow, short: 'Text' },
  h1: { icon: Heading1, short: 'Heading 1' },
  h2: { icon: Heading2, short: 'Heading 2' },
  h3: { icon: Heading3, short: 'Heading 3' },
  bullets: { icon: List, short: 'Bullet list' },
  numbered: { icon: ListOrdered, short: 'Numbered list' },
  quote: { icon: Quote, short: 'Quote' },
  'code-block': { icon: CodeXml, short: 'Code block' },
  undo: { icon: Undo2 },
  redo: { icon: Redo2 },
  link: { icon: Link, short: 'Link on selection' },
  table: { icon: Table, short: 'Table' },
  embed: { icon: Clapperboard, short: 'Embed' },
  'add-resource-Links': { icon: Link, short: 'Link' },
  'add-resource-Images': { icon: Image, short: 'Image' },
  write: { icon: Sparkles, short: 'Write with AI' },
};
const groupIcons: Record<string, LucideIcon> = {
  AI: Sparkles,
  Notes: StickyNote,
  Documents: FileText,
  'Switch document': FileText,
  Projects: Folder,
  View: PanelLeft,
  Settings,
  Chat: MessageSquare,
};
/** The compact name used in narrow menus. */
export const commandName = (command: AppCommand) =>
  appearance[command.id]?.short ?? command.label;
const searchValue = (command: AppCommand) =>
  `${command.label} ${command.subject ?? ''} ${command.id}`;
const searchKeywords = (command: AppCommand) => [
  ...(command.keywords ?? []),
  commandName(command),
];

/** Commands matching `search`, best first, scored the same way as the palette. */
export function matchCommands(commands: AppCommand[], search: string) {
  if (!search.trim()) return commands;
  return commands
    .map((command) => ({
      command,
      score: defaultFilter(
        searchValue(command),
        search,
        searchKeywords(command),
      ),
    }))
    .filter((match) => match.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((match) => match.command);
}

/** One command's icon, name, and shortcut, as shown in the palette and the "/" menu. */
export function CommandRow({
  command,
  shortcut,
  short = false,
}: {
  command: AppCommand;
  shortcut?: string;
  /** Use the compact name, for narrow menus. */
  short?: boolean;
}) {
  const format = useFormatForDisplay();
  const Icon =
    appearance[command.id]?.icon ?? groupIcons[command.group] ?? CommandIcon;
  return (
    <>
      <span className="command-icon" aria-hidden="true">
        <Icon size={15} />
      </span>
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        {short ? commandName(command) : command.label}
        {command.subject && (
          <span className="ml-1.5 rounded border border-border bg-background px-1.5 py-px text-xs">
            {command.subject}
          </span>
        )}
      </span>
      {shortcut && (
        <CommandShortcut>{format(shortcut as Hotkey)}</CommandShortcut>
      )}
    </>
  );
}
const recentKey = 'schreibtisch.recent-commands';
// Shown before typing; every other command appears once the user searches.
const suggestedIds = [
  'new-document',
  'ask-ai',
  'left',
  'right',
  'zen',
  'back-document',
  'writing',
  'settings',
];
function readRecent() {
  try {
    return z
      .array(z.string())
      .parse(JSON.parse(localStorage.getItem(recentKey) ?? '[]'));
  } catch {
    return [];
  }
}

export function CommandPalette({
  open,
  onOpenChange,
  commands,
  shortcuts = {},
  showAll = false,
  onDismiss,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  commands: AppCommand[];
  shortcuts?: Record<string, string>;
  /** List every command before the user types, for short scoped lists. */
  showAll?: boolean;
  /** Called when the palette closes without running a command. */
  onDismiss?: () => void;
}) {
  const selected = useRef(false);
  const [search, setSearch] = useState('');
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => {
    if (!open) return;
    setSearch('');
    setRecent(readRecent());
  }, [open]);
  const available = commands.filter((command) => !command.disabled);
  const groups: [string, AppCommand[]][] =
    search.trim() || showAll
      ? [...new Set(commands.map((command) => command.group))].map((group) => [
          group,
          commands.filter((command) => command.group === group),
        ])
      : [
          [
            'Recent',
            recent.flatMap((id) => available.filter((item) => item.id === id)),
          ],
          [
            'Suggestions',
            suggestedIds.flatMap((id) =>
              recent.includes(id)
                ? []
                : available.filter((item) => item.id === id),
            ),
          ],
        ];
  const run = (command: AppCommand) => {
    try {
      localStorage.setItem(
        recentKey,
        JSON.stringify(
          [command.id, ...readRecent().filter((id) => id !== command.id)].slice(
            0,
            5,
          ),
        ),
      );
    } catch {}
    selected.current = true;
    onOpenChange(false);
    command.run();
  };
  return (
    <CommandDialog
      open={open}
      onOpenChange={(open) => {
        onOpenChange(open);
        if (!open) onDismiss?.();
      }}
      finalFocus={() => {
        const restore = !selected.current;
        selected.current = false;
        return restore;
      }}
    >
      <Command label="Commands" loop>
        <CommandInput
          autoFocus
          value={search}
          onValueChange={setSearch}
          placeholder={
            showAll
              ? 'Search formatting and insert commands…'
              : 'Search actions, documents, projects…'
          }
          aria-label="Search commands"
        />
        <CommandList>
          <CommandEmpty>No matching commands.</CommandEmpty>
          {groups.map(
            ([group, items]) =>
              items.length > 0 && (
                <CommandGroup key={group} heading={group}>
                  {items.map((command) => (
                    <CommandItem
                      key={command.id}
                      value={searchValue(command)}
                      keywords={searchKeywords(command)}
                      disabled={command.disabled}
                      onSelect={() => run(command)}
                    >
                      <CommandRow
                        command={command}
                        shortcut={shortcuts[command.id]}
                      />
                    </CommandItem>
                  ))}
                </CommandGroup>
              ),
          )}
        </CommandList>
        {!search.trim() && !showAll && (
          <p className="px-3 pt-1 pb-2 text-xs text-muted-foreground">
            Type to search all {commands.length} commands.
          </p>
        )}
      </Command>
    </CommandDialog>
  );
}
