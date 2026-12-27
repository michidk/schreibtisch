import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseHTML } from 'linkedom';
import { ScrollBar } from '../src/components/ui/scroll-area';
import { ScrollArea as ScrollAreaPrimitive } from '@base-ui/react/scroll-area';

for (const orientation of ['vertical', 'horizontal'] as const) {
  test(`${orientation} scrollbar dimensions target Base UI orientation attributes`, () => {
    const markup = renderToStaticMarkup(
      <ScrollAreaPrimitive.Root>
        <ScrollAreaPrimitive.Viewport>Writing</ScrollAreaPrimitive.Viewport>
        <ScrollBar orientation={orientation} keepMounted />
      </ScrollAreaPrimitive.Root>,
    );
    const page = parseHTML(`<html><body>${markup}</body></html>`).document;
    const track = page.querySelector('[data-slot="scroll-area-scrollbar"]')!;
    expect(track.getAttribute('data-orientation')).toBe(orientation);
    expect(track.classList.contains('data-[orientation=vertical]:w-2.5')).toBe(
      true,
    );
    expect(
      track.classList.contains('data-[orientation=horizontal]:h-2.5'),
    ).toBe(true);
    expect(
      track.classList.contains('data-[orientation=horizontal]:flex-col'),
    ).toBe(true);
    expect(track.className).not.toContain('data-vertical:');
    expect(track.className).not.toContain('data-horizontal:');
    expect(
      track.querySelector('[data-slot="scroll-area-thumb"]'),
    ).not.toBeNull();
  });
}
