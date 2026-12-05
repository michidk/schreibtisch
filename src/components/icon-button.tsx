import type { ComponentProps } from 'react';
import { Button } from './ui/button';
import { ActionTooltip } from './action-tooltip';

type IconButtonProps = Omit<
  ComponentProps<typeof Button>,
  'size' | 'aria-label'
> & {
  'aria-label': string;
  size?: 'icon' | 'icon-xs' | 'icon-sm' | 'icon-lg';
  description?: string;
  shortcut?: string;
};

export function IconButton({
  children,
  'aria-label': label,
  title,
  description,
  shortcut,
  size = 'icon-sm',
  variant = 'ghost',
  ...props
}: IconButtonProps) {
  return (
    <ActionTooltip
      label={title || label}
      description={description}
      shortcut={shortcut}
    >
      <Button
        type="button"
        {...props}
        size={size}
        variant={variant}
        aria-label={label}
      >
        {children}
      </Button>
    </ActionTooltip>
  );
}
