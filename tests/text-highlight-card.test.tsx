import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { TextHighlightCard } from '../src/routes/-components/text-highlight-card';
import type { TextHighlight } from '../src/modules/documents/text-highlight';

test('chat highlight results expose a labeled replay action and use the shared wrapping tool card', () => {
  const highlight: TextHighlight = {
    documentId: 'document',
    generation: 1,
    passages: [
      {
        id: crypto.randomUUID(),
        documentId: 'document',
        generation: 1,
        text: 'A passage',
        anchor: [1],
        focus: [2],
      },
    ],
  };
  const html = renderToStaticMarkup(
    <TextHighlightCard highlight={highlight} onReveal={() => {}} />,
  );
  expect(html).toContain('Located 1 passage');
  expect(html).toContain('Show in document');
  expect(html).toContain('<button');
  expect(html).toContain('proposed-changes-card');
  expect(html).not.toContain('title=');
});
