/** Normalize web clipboard HTML before Plate's rich-text parser sees it. */
export function prepareClipboardHTML(html: string, document: Document) {
  const source = html.match(
    /<!--\s*SourceURL:\s*(https?:\/\/[^\s<]+)\s*-->/i,
  )?.[1];
  const base =
    document.querySelector('base[href]')?.getAttribute('href') ?? source;
  document
    .querySelectorAll('script,style,meta,link,base')
    .forEach((node) => node.remove());
  for (const image of document.querySelectorAll('img')) {
    const picture = image.closest('picture');
    const srcset =
      image.getAttribute('data-srcset') ||
      image.getAttribute('srcset') ||
      picture?.querySelector('source[srcset]')?.getAttribute('srcset');
    const url =
      image.getAttribute('data-original') ||
      image.getAttribute('data-src') ||
      image.getAttribute('data-lazy-src') ||
      srcset?.split(',').at(-1)?.trim().split(/\s+/)[0] ||
      image.getAttribute('src');
    if (!url) continue;
    try {
      const resolved = base
        ? new URL(url, base).href
        : url.startsWith('//')
          ? `https:${url}`
          : url;
      image.setAttribute('src', resolved);
    } catch {
      image.setAttribute('src', url);
    }
    image.removeAttribute('srcset');
    image.removeAttribute('sizes');
  }
  return document.body.innerHTML;
}

export function parseImageHTML({
  element,
  type,
}: {
  element: HTMLElement;
  type: string;
}) {
  return {
    type,
    url: element.getAttribute('src'),
    alt: element.getAttribute('alt') ?? '',
    caption: [{ text: element.getAttribute('alt') ?? '' }],
  };
}
