import type { ReactElement } from 'react';
import { ActionTooltip } from '../src/components/action-tooltip';
import { unavailableMessage } from './model';

export function AIUnavailable({
  label,
  children,
}: {
  label: string;
  children: ReactElement;
}) {
  return (
    <ActionTooltip
      label={`${label} · unavailable in demo`}
      description={unavailableMessage}
    >
      <span
        className="demo-unavailable"
        tabIndex={0}
        aria-label={`${label}: unavailable in demo`}
        aria-disabled="true"
        onClickCapture={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        {children}
      </span>
    </ActionTooltip>
  );
}
