import { ContextMenu } from '@base-ui/react/context-menu';
import { Popover } from '@base-ui/react/popover';
import { Link } from '@tanstack/react-router';
import { useId, useRef, useState, type SyntheticEvent } from 'react';
import { ActionTooltip } from '../../components/action-tooltip';
import { Button } from '../../components/ui/button';
import { taskLabels } from '../../modules/ai/config';

export function SelectionAIMenu({
  chatEnabled,
  editingEnabled,
  onChat,
  onAlternatives,
  onRewrite,
}: {
  chatEnabled: boolean;
  editingEnabled: boolean;
  onChat: () => void;
  onAlternatives: () => void;
  onRewrite: () => void;
}) {
  const [unavailable, setUnavailable] = useState<{
    task: string;
    anchor: HTMLElement;
  } | null>(null);
  const popup = useRef<HTMLDivElement>(null);
  const lastAnchor = useRef<HTMLElement | null>(null);
  const ignoreRestoredFocus = useRef(false);
  const descriptionId = useId();
  const actions = [
    {
      label: 'Add to chat',
      task: 'Chat',
      enabled: chatEnabled,
      description:
        'Reference this passage in the side chat so AI can discuss or edit the selection.',
      run: onChat,
    },
    {
      label: 'Alternative wording…',
      task: 'Editing',
      enabled: editingEnabled,
      description:
        'Generate five distinct ways to express this selection, then choose one to apply.',
      run: onAlternatives,
    },
    {
      label: 'Rewrite…',
      task: 'Editing',
      enabled: editingEnabled,
      description:
        'Improve wording, correct grammar, or give your own instructions. Review the changes inline before accepting.',
      run: onRewrite,
    },
  ];
  return (
    <Popover.Root
      open={unavailable !== null}
      onOpenChange={(open, details) => {
        const target = details.event.target;
        if (
          !open &&
          details.reason === 'outside-press' &&
          target instanceof Node &&
          unavailable?.anchor.closest('[role="menu"]')?.contains(target)
        ) {
          details.cancel();
          return;
        }
        if (!open) setUnavailable(null);
      }}
    >
      {actions.map((action) => {
        const explain = (event: SyntheticEvent<HTMLElement>) => {
          if (!action.enabled) {
            lastAnchor.current = event.currentTarget;
            setUnavailable({ task: action.task, anchor: event.currentTarget });
          }
        };
        const item = (
          <ContextMenu.Item
            key={action.label}
            disabled={!action.enabled}
            aria-describedby={!action.enabled ? descriptionId : undefined}
            closeOnClick={action.enabled}
            onClick={action.run}
            onPointerEnter={explain}
            onFocus={(event) => {
              if (ignoreRestoredFocus.current) {
                ignoreRestoredFocus.current = false;
                return;
              }
              explain(event);
            }}
            onClickCapture={explain}
            onKeyDownCapture={(event) => {
              if (
                !action.enabled &&
                (event.key === 'Enter' || event.key === ' ')
              ) {
                event.preventDefault();
                event.stopPropagation();
                explain(event);
                requestAnimationFrame(() => popup.current?.focus());
              }
            }}
          >
            {action.label}
          </ContextMenu.Item>
        );
        return action.enabled ? (
          <ActionTooltip
            key={action.label}
            label={action.label}
            description={action.description}
            side="right"
          >
            {item}
          </ActionTooltip>
        ) : (
          item
        );
      })}
      <Popover.Portal>
        <Popover.Positioner
          anchor={unavailable?.anchor}
          side="right"
          align="start"
          sideOffset={8}
          collisionPadding={12}
          className="z-50"
        >
          <Popover.Popup
            ref={popup}
            tabIndex={-1}
            className="model-requirement-popover"
            initialFocus={false}
            finalFocus={(type) => {
              if (type !== 'keyboard' || !lastAnchor.current?.isConnected)
                return false;
              ignoreRestoredFocus.current = true;
              return lastAnchor.current;
            }}
          >
            <Popover.Title>{unavailable?.task} model required</Popover.Title>
            <Popover.Description id={descriptionId}>
              This action is unavailable because no working{' '}
              {unavailable?.task.toLowerCase()} model is assigned. Connect an AI
              provider with an API key, then choose a model for{' '}
              {taskLabels[unavailable?.task === 'Chat' ? 'chat' : 'editing']} in
              Global settings → AI providers and tasks.
            </Popover.Description>
            <div className="model-requirement-actions">
              <Button
                nativeButton={false}
                render={<Link to="/settings" hash="ai-providers" />}
              >
                Configure AI models
              </Button>
              <Popover.Close render={<Button variant="ghost" />}>
                Close
              </Popover.Close>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
