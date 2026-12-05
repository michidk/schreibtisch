import type { ComponentProps, ReactElement } from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';

type ActionTooltipProps = {
  children: ReactElement;
  capability?: 'ai';
  label: string;
  description?: string;
  shortcut?: string;
  side?: ComponentProps<typeof TooltipContent>['side'];
};

/** Compose with an existing button, link or menu trigger without adding a button. */
export function ActionTooltip({
  children,
  label,
  description,
  shortcut,
  side,
}: ActionTooltipProps) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent side={side}>
        <div className="action-tooltip-heading">
          <span>{label}</span>
          {shortcut && <kbd>{shortcut}</kbd>}
        </div>
        {description && (
          <p className="action-tooltip-description">{description}</p>
        )}
      </TooltipContent>
    </Tooltip>
  );
}
