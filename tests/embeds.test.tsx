import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseHTML } from 'linkedom';
import { DocumentEmbed } from '../src/components/document-embed';
import { Markdown } from '../src/components/markdown';
import { TooltipProvider } from '../src/components/ui/tooltip';
import { embedMarkdownTitle } from '../src/modules/documents/embeds';

const gistUrl = 'https://gist.github.com/octocat/6cad326836d38bd3a7ae';
function render(url: string) {
  const html = renderToStaticMarkup(
    <TooltipProvider>
      <DocumentEmbed url={url} />
    </TooltipProvider>,
  );
  return parseHTML(`<html><body>${html}</body></html>`).document;
}

test('YouTube rendering uses an allowlisted privacy-enhanced player and source fallback', () => {
  const document = render('https://youtu.be/M7lc1UVf-VE?t=90');
  const frame = document.querySelector('iframe')!;
  expect(frame.getAttribute('src')).toBe(
    'https://www.youtube-nocookie.com/embed/M7lc1UVf-VE?start=90',
  );
  expect(frame.getAttribute('referrerPolicy')).toBe(
    'strict-origin-when-cross-origin',
  );
  expect(frame.getAttribute('loading')).toBe('lazy');
  expect(frame.hasAttribute('allowFullScreen')).toBe(true);
  expect(frame.getAttribute('title')).toBe('YouTube video');
  expect(frame.getAttribute('allow')).not.toContain('autoplay');
  expect(frame.getAttribute('sandbox')).not.toContain('allow-top-navigation');
  expect(document.querySelector('a')?.getAttribute('href')).toBe(
    'https://www.youtube.com/watch?v=M7lc1UVf-VE&t=90s',
  );
});

test('gist script runs only in an opaque sandbox with a restrictive content policy', () => {
  const document = render(gistUrl);
  expect(document.querySelector('script')).toBeNull();
  const frame = document.querySelector('iframe')!;
  expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
  expect(frame.hasAttribute('src')).toBe(false);
  const inner = parseHTML(frame.getAttribute('srcDoc')!).document;
  expect(inner.querySelector('script')?.getAttribute('src')).toBe(
    `${gistUrl}.js`,
  );
  expect(
    inner
      .querySelector('meta[http-equiv="Content-Security-Policy"]')
      ?.getAttribute('content'),
  ).toContain("default-src 'none'");
  expect(document.querySelector('a')?.getAttribute('href')).toBe(gistUrl);
});

test('untrusted stored embed URLs cannot produce an iframe, script, or external link', () => {
  for (const url of [
    'javascript:alert(1)',
    'https://evil.example/iframe',
    `${gistUrl}/%22%3E%3Cscript%3E`,
  ]) {
    const document = render(url);
    expect(document.querySelector('iframe, script, a')).toBeNull();
    expect(document.body.textContent).toContain('Unsupported embed');
  }
});

test('Markdown previews render only explicitly marked, supported standalone embed links', () => {
  const renderMarkdown = (text: string) =>
    renderToStaticMarkup(
      <TooltipProvider>
        <Markdown>{text}</Markdown>
      </TooltipProvider>,
    );
  const html = renderMarkdown(
    `[GitHub Gist](${gistUrl} "${embedMarkdownTitle}")`,
  );
  expect(html).toContain('<iframe');
  expect(html).not.toContain('<p><figure');
  for (const text of [
    `[Normal](${gistUrl})`,
    `In a sentence [GitHub Gist](${gistUrl} "${embedMarkdownTitle}")`,
    `[Unsupported](https://evil.example "${embedMarkdownTitle}")`,
    `\`\`\`md\n[GitHub Gist](${gistUrl} "${embedMarkdownTitle}")\n\`\`\``,
  ])
    expect(renderMarkdown(text)).not.toContain('<iframe');
});
