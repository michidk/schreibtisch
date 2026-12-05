import { cloneElement, isValidElement, type ComponentProps } from 'react';
import { ActionTooltip as SharedActionTooltip } from '../src/components/action-tooltip.tsx';
import { unavailableMessage } from './model';
export function ActionTooltip(
  props: ComponentProps<typeof SharedActionTooltip>,
) {
  if (props.capability !== 'ai') return <SharedActionTooltip {...props} />;
  const child = props.children;
  const prevent = (event: {
    preventDefault: () => void;
    stopPropagation: () => void;
  }) => {
    event.preventDefault();
    event.stopPropagation();
  };
  return (
    <SharedActionTooltip {...props} description={unavailableMessage}>
      <span
        className="demo-ai-unavailable"
        role="button"
        tabIndex={0}
        aria-disabled="true"
        onClickCapture={prevent}
        onPointerDownCapture={prevent}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') prevent(event);
        }}
      >
        {isValidElement<ComponentProps<'button'>>(child)
          ? cloneElement(child, { disabled: true })
          : child}
      </span>
    </SharedActionTooltip>
  );
}
