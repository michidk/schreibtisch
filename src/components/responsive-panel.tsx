import type { ReactNode } from 'react';
import { ResizableSidebar } from './resizable-sidebar';
import { Dialog } from '@base-ui/react/dialog';
import { X } from 'lucide-react';
import { useMobileLayout } from '../lib/use-mobile-layout';
import { IconButton } from './icon-button';

export function ResponsivePanel({
  open,
  onOpenChange,
  side,
  label,
  className,
  children,
  resizable = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  side: 'left' | 'right';
  label: string;
  className: string;
  children: ReactNode;
  resizable?: boolean;
}) {
  const mobile = useMobileLayout();
  if (!mobile)
    return open ? (
      resizable ? (
        <ResizableSidebar
          side={side}
          label={label}
          className={className}
          onCollapse={() => onOpenChange(false)}
        >
          {children}
        </ResizableSidebar>
      ) : (
        <aside className={className} aria-label={label}>
          {children}
        </aside>
      )
    ) : null;
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="mobile-panel-backdrop" />
        <Dialog.Popup className={`mobile-panel mobile-panel-${side}`}>
          <div className="mobile-panel-heading">
            <Dialog.Title>{label}</Dialog.Title>
            <IconButton
              aria-label={`Close ${label.toLowerCase()}`}
              onClick={() => onOpenChange(false)}
            >
              <X />
            </IconButton>
          </div>
          <div className={`mobile-panel-body ${className}`}>{children}</div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
