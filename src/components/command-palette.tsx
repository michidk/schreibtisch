import { ScrollArea } from './ui/scroll-area';
import { useRef } from 'react';
import { Command } from 'cmdk';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './ui/dialog';
export type AppCommand = {
  id: string;
  label: string;
  group: string;
  keywords?: string[];
  disabled?: boolean;
  run: () => void;
};
export function CommandPalette({
  open,
  onOpenChange,
  commands,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  commands: AppCommand[];
}) {
  const selected = useRef(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="command-dialog"
        finalFocus={() => {
          const restore = !selected.current;
          selected.current = false;
          return restore;
        }}
      >
        <DialogHeader>
          <DialogTitle>Commands</DialogTitle>
        </DialogHeader>
        <Command label="Commands" loop>
          <Command.Input
            autoFocus
            placeholder="Search actions, documents, projects…"
            aria-label="Search commands"
          />
          <ScrollArea render={<Command.List />}>
            <Command.Empty>No matching commands.</Command.Empty>
            {[...new Set(commands.map((command) => command.group))].map(
              (group) => (
                <Command.Group key={group} heading={group}>
                  {commands
                    .filter((command) => command.group === group)
                    .map((command) => (
                      <Command.Item
                        key={command.id}
                        value={`${command.label} ${command.id}`}
                        keywords={command.keywords}
                        disabled={command.disabled}
                        onSelect={() => {
                          selected.current = true;
                          onOpenChange(false);
                          command.run();
                        }}
                      >
                        {command.label}
                      </Command.Item>
                    ))}
                </Command.Group>
              ),
            )}
          </ScrollArea>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
