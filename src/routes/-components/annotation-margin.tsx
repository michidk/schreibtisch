import { Popover } from '@base-ui/react/popover';
import { X } from 'lucide-react';
import { IconButton } from '../../components/icon-button';
import { ScrollArea } from '../../components/ui/scroll-area';
import { layoutAnnotations } from '../../modules/documents/annotation-layout';
import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import type { SlateEditor, TRange } from 'platejs';

export type MarginAnnotation = {
  id: string;
  range: TRange | null;
  element?: () => HTMLElement | undefined;
  /** Controls shown above the content: in the popover heading or at the top of a margin card. */
  actions?: ReactNode;
  content: ReactNode;
};

/** Lay out cards in document coordinates, pushing neighbours down to avoid overlap. */
export function AnnotationMargin({
  editor,
  sheet,
  items,
  collapsed,
  activeId,
  onDismiss,
}: {
  editor: SlateEditor;
  sheet: RefObject<HTMLDivElement | null>;
  items: MarginAnnotation[];
  collapsed: boolean;
  activeId: string | null;
  onDismiss: () => void;
}) {
  const rail = useRef<HTMLElement>(null);
  const [height, setHeight] = useState(0);
  const [positions, setPositions] = useState<Record<string, number>>({});
  useLayoutEffect(() => {
    const container = sheet.current;
    if (!container || !rail.current || collapsed) return;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const top = container.getBoundingClientRect().top;
        const measured = items.map((item) => {
          let topOffset: number | null = null;
          const element = item.element?.();
          if (element) {
            topOffset = element.getBoundingClientRect().top - top;
          } else if (item.range) {
            try {
              const domRange = editor.api.toDOMRange(item.range);
              if (domRange)
                topOffset = domRange.getBoundingClientRect().top - top;
            } catch {}
          }
          const card = [...(rail.current?.children ?? [])].find(
            (element) => element.getAttribute('data-annotation-id') === item.id,
          );
          return {
            id: item.id,
            top: topOffset,
            height: card?.getBoundingClientRect().height ?? 100,
          };
        });
        const layout = layoutAnnotations(measured);
        setHeight(layout.height);
        const next = layout.positions;
        setPositions((previous) =>
          JSON.stringify(previous) === JSON.stringify(next) ? previous : next,
        );
      });
    };
    const resize = new ResizeObserver(measure);
    resize.observe(container);
    for (const card of rail.current.children) resize.observe(card);
    const mutation = new MutationObserver(measure);
    mutation.observe(container, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    measure();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      mutation.disconnect();
    };
  }, [editor, sheet, items, collapsed]);
  const active = collapsed
    ? items.find((item) => item.id === activeId)
    : undefined;
  const anchor = useMemo(
    () => ({
      get contextElement() {
        return sheet.current ?? undefined;
      },
      getBoundingClientRect: () => {
        const element = active?.element?.();
        if (element) return element.getBoundingClientRect();
        if (active?.range) {
          try {
            const range = editor.api.toDOMRange(active.range);
            if (range) return range.getBoundingClientRect();
          } catch {}
        }
        return sheet.current?.getBoundingClientRect() ?? new DOMRect();
      },
    }),
    [active, editor, sheet],
  );
  if (collapsed)
    return (
      <Popover.Root
        open={!!active}
        onOpenChange={(open) => {
          if (!open) onDismiss();
        }}
      >
        <Popover.Portal>
          <Popover.Positioner
            anchor={anchor}
            side="bottom"
            align="start"
            sideOffset={8}
            collisionPadding={12}
            className="annotation-popover-positioner"
          >
            <Popover.Popup
              className="annotation-popover"
              aria-label="Document annotation"
              initialFocus={false}
              finalFocus={false}
            >
              <div className="annotation-popover-heading">
                {active?.actions ?? <span>Annotation</span>}
                <IconButton
                  aria-label="Close annotation"
                  description="Dismiss this popover. The note stays attached to its passage."
                  size="icon-xs"
                  onClick={onDismiss}
                >
                  <X />
                </IconButton>
              </div>
              <ScrollArea
                className="annotation-popover-scroll"
                contentStyle={{ minWidth: 0, width: '100%' }}
              >
                {active && (
                  <section
                    data-annotation-id={active.id}
                    className="annotation-card"
                  >
                    {active.content}
                  </section>
                )}
              </ScrollArea>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    );
  if (!items.length) return null;
  return (
    <aside
      ref={rail}
      className="annotation-margin"
      aria-label="Document annotations"
      contentEditable={false}
      style={{ minHeight: height }}
    >
      {items.map((item) => (
        <section
          key={item.id}
          data-annotation-id={item.id}
          className="annotation-card"
          style={{ top: positions[item.id] ?? 0 }}
        >
          {item.actions && (
            <div className="annotation-toolbar">{item.actions}</div>
          )}
          {item.content}
        </section>
      ))}
    </aside>
  );
}
