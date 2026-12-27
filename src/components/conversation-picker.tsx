import { useState, type Ref } from 'react';
import { Popover } from '@base-ui/react/popover';
import { Check, ChevronDown, Trash2 } from 'lucide-react';
import { Button } from './ui/button';
import { IconButton } from './icon-button';
import { ActionTooltip } from './action-tooltip';

type ConversationChoices = {
  conversations: { id: string; title: string }[];
  value: string | null;
  disabled?: boolean;
  onSelect: (id: string) => void;
  onDelete: (conversation: { id: string; title: string }) => void;
};

export function ConversationList({
  conversations,
  value,
  disabled,
  onSelect,
  onDelete,
}: ConversationChoices) {
  return (
    <ul className="conversation-list">
      {conversations.map((conversation) => (
        <li key={conversation.id} className="flex min-w-0 items-center gap-1">
          <ActionTooltip
            label="Open conversation"
            description="Switch chats without stopping AI work in other conversations."
          >
            <Button
              className="h-auto min-h-11 min-w-0 flex-1 justify-start whitespace-normal text-left"
              variant="ghost"
              disabled={disabled}
              aria-current={conversation.id === value ? 'true' : undefined}
              onClick={() => onSelect(conversation.id)}
            >
              <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
                {conversation.title}
              </span>
              {conversation.id === value && (
                <Check aria-label="Current conversation" />
              )}
            </Button>
          </ActionTooltip>
          <IconButton
            aria-label={`Delete conversation: ${conversation.title}`}
            description="Permanently delete this chat and its history after confirmation."
            className="min-h-11 min-w-11"
            disabled={disabled}
            onClick={() => onDelete(conversation)}
          >
            <Trash2 />
          </IconButton>
        </li>
      ))}
      {conversations.length === 0 && (
        <li className="p-2 text-sm text-muted-foreground">
          No conversations yet.
        </li>
      )}
    </ul>
  );
}

export function ConversationPicker({
  triggerRef,
  ...props
}: ConversationChoices & { triggerRef?: Ref<HTMLButtonElement> }) {
  const [open, setOpen] = useState(false);
  const selected = props.conversations.find(
    (conversation) => conversation.id === props.value,
  );
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <ActionTooltip
        label="Choose conversation"
        description="Switch chats or delete a conversation and its history."
      >
        <Popover.Trigger
          ref={triggerRef}
          render={
            <Button
              variant="outline"
              className="min-h-11 min-w-0 flex-1 justify-between"
            />
          }
          aria-label="Conversation"
          disabled={props.disabled}
        >
          <span className="truncate">
            {selected?.title ?? 'New conversation'}
          </span>
          <ChevronDown />
        </Popover.Trigger>
      </ActionTooltip>
      <Popover.Portal>
        <Popover.Positioner
          sideOffset={6}
          align="start"
          collisionPadding={8}
          className="isolate z-50"
        >
          <Popover.Popup
            aria-label="Conversations"
            className="max-h-(--available-height) w-(--anchor-width) max-w-[calc(100vw-16px)] overflow-y-auto rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-md outline-none"
          >
            <ConversationList
              {...props}
              onSelect={(id) => {
                setOpen(false);
                props.onSelect(id);
              }}
              onDelete={(conversation) => {
                setOpen(false);
                props.onDelete(conversation);
              }}
            />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
