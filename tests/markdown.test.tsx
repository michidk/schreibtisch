import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { Markdown } from '../src/components/markdown';

test('renders writing formatting, GFM tables and task lists', () => {
  const html = renderToStaticMarkup(
    <Markdown>
      {
        '# Heading\n\n**Bold** and *italic* with [source](https://example.com).\n\n- [x] Done\n- [ ] Later\n\n| Key | Value |\n| --- | --- |\n| One | Two |\n\n```js\nconst n = 1;\n```'
      }
    </Markdown>,
  );
  expect(html).toContain('<h1>Heading</h1>');
  expect(html).toContain('<strong>Bold</strong>');
  expect(html).toContain('<em>italic</em>');
  expect(html).toContain('href="https://example.com"');
  expect(html).toContain('type="checkbox"');
  expect(html).toContain('<table>');
  expect(html).toContain('language-js');
});

test('does not execute raw HTML or unsafe Markdown URLs', () => {
  const html = renderToStaticMarkup(
    <Markdown>
      {
        '<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[unsafe](javascript:alert%281%29)\n\n![unsafe](javascript:alert%281%29)'
      }
    </Markdown>,
  );
  expect(html).not.toContain('<script');
  expect(html).not.toContain('onerror');
  expect(html).not.toContain('javascript:');
});
