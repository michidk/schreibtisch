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
  const format = useFormatForDisplay();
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
                      value={`${command.label} ${command.subject ?? ''} ${command.id}`}
                      keywords={command.keywords}
                      disabled={command.disabled}
                      onSelect={() => run(command)}
                    >
                      <span className="min-w-0 [overflow-wrap:anywhere]">
                        {command.label}
                        {command.subject && (
                          <span className="ml-1.5 rounded border border-border bg-background px-1.5 py-px text-xs">
                            {command.subject}
                          </span>
                        )}
                      </span>
                      {shortcuts[command.id] && (
                        <CommandShortcut>
                          {format(shortcuts[command.id] as Hotkey)}
                        </CommandShortcut>
                      )}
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
