import {
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type PointerEvent,
} from 'react';
import { ActionTooltip } from './action-tooltip';
import {
  clampPanelWidth,
  panelSizes,
  panelWidthLimits,
  type PanelSide,
} from '../modules/documents/panel-width';

export function ResizableSidebar({
  side,
  label,
  className,
  children,
  onCollapse,
}: {
  side: PanelSide;
  label: string;
  className: string;
  children: ReactNode;
  onCollapse: () => void;
}) {
  const storageKey = `schreibtisch.sidebar-width:${side}`;
  const panelId = useId();
  const panel = useRef<HTMLElement>(null);
  const [preferredWidth, setPreferredWidth] = useState(
    panelSizes[side].initial,
  );
  const [viewport, setViewport] = useState(1280);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{
    pointerId: number;
    x: number;
    width: number;
    original: number;
    moved: boolean;
  } | null>(null);
  const latestWidth = useRef(preferredWidth);
  useEffect(() => {
    const updateViewport = () => setViewport(window.innerWidth);
    updateViewport();
    const read = () => {
      try {
        const saved = localStorage.getItem(storageKey);
        const width = saved === null ? panelSizes[side].initial : Number(saved);
        if (Number.isFinite(width) && width > 0) setPreferredWidth(width);
      } catch {
        /* Storage can be unavailable in private browser contexts. */
      }
    };
    read();
    window.addEventListener('resize', updateViewport);
    window.addEventListener('storage', read);
    return () => {
      window.removeEventListener('resize', updateViewport);
      window.removeEventListener('storage', read);
    };
  }, [storageKey, side]);
  const width = clampPanelWidth(side, preferredWidth, viewport);
  const limits = panelWidthLimits(side, viewport);
  const setWidth = (next: number, save: boolean) => {
    const clamped = clampPanelWidth(side, next, window.innerWidth);
    latestWidth.current = clamped;
    setPreferredWidth(clamped);
    if (save) {
      try {
        localStorage.setItem(storageKey, String(clamped));
      } catch {}
    }
  };
  const finish = (event: PointerEvent<HTMLDivElement>, cancel = false) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
    if (cancel) setPreferredWidth(current.original);
    else if (current.moved) setWidth(latestWidth.current, true);
    else onCollapse();
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  };
  return (
    <aside
      ref={panel}
      id={panelId}
      className={`${className} resizable-sidebar${dragging ? ' is-resizing' : ''}`}
      aria-label={label}
      style={{ width }}
    >
      {children}
      <ActionTooltip
        label={`Resize ${label.toLowerCase()}`}
        description="Click to collapse or drag to resize. Use arrow keys to adjust the width, Enter to collapse, or Escape to reset the width."
      >
        <div
          className={`sidebar-resize-handle sidebar-resize-${side}`}
          role="separator"
          tabIndex={0}
          aria-label={`Resize ${label.toLowerCase()}`}
          aria-orientation="vertical"
          aria-controls={panelId}
          aria-valuemin={limits.min}
          aria-valuemax={limits.max}
          aria-valuenow={width}
          aria-valuetext={`${width} pixels`}
          onPointerDown={(event) => {
            if (event.button !== 0 || !event.isPrimary) return;
            event.preventDefault();
            event.currentTarget.focus();
            const actual =
              panel.current?.getBoundingClientRect().width ?? width;
            drag.current = {
              pointerId: event.pointerId,
              x: event.clientX,
              width: actual,
              original: preferredWidth,
              moved: false,
            };
            latestWidth.current = actual;
            event.currentTarget.setPointerCapture(event.pointerId);
            setDragging(true);
          }}
          onPointerMove={(event) => {
            const current = drag.current;
            if (!current || current.pointerId !== event.pointerId) return;
            if (!current.moved && Math.abs(event.clientX - current.x) < 4)
              return;
            current.moved = true;
            setWidth(
              current.width +
                (event.clientX - current.x) * (side === 'left' ? 1 : -1),
              false,
            );
          }}
          onPointerUp={(event) => finish(event)}
          onPointerCancel={(event) => finish(event, true)}
          onLostPointerCapture={(event) => finish(event, true)}
          onKeyDown={(event) => {
            if (drag.current) return;
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              onCollapse();
              return;
            }
            const direction = side === 'left' ? 1 : -1;
            const step = event.shiftKey ? 40 : 10;
            const next =
              event.key === 'ArrowRight'
                ? width + direction * step
                : event.key === 'ArrowLeft'
                  ? width - direction * step
                  : event.key === 'Home'
                    ? limits.min
                    : event.key === 'End'
                      ? limits.max
                      : event.key === 'Escape'
                        ? panelSizes[side].initial
                        : null;
            if (next === null) return;
            event.preventDefault();
            setWidth(next, true);
          }}
        />
      </ActionTooltip>
    </aside>
  );
}
