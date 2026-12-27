import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { parseHTML } from 'linkedom';
import { HistoryPane } from '../src/routes/-components/document-history';
import { TooltipProvider } from '../src/components/ui/tooltip';
import { documentDetailSchema } from '../src/lib/api';
import { openStore } from '../src/server/store';

test('history keeps export and restore together in one wrapping action row', () => {
  const store = openStore(':memory:');
  const document = documentDetailSchema.parse({
    ...store.createDocument(),
    conversations: [],
    assets: [],
  });
  const client = new QueryClient();
  const version = { id: 'snapshot', reason: 'AI passage edit', createdAt: 123 };
  client.setQueryData(['versions', document.id], [version]);
  client.setQueryData(['version-detail', document.id, version.id], {
    ...version,
    markdown: 'Updated writing.',
    previous: null,
  });
  try {
    const markup = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <HistoryPane
            document={document}
            flush={async () => {}}
            onExpand={() => {}}
          />
        </TooltipProvider>
      </QueryClientProvider>,
    );
    const page = parseHTML(`<html><body>${markup}</body></html>`).document;
    const actions = page.querySelector('.history-version-actions');
    expect(actions).not.toBeNull();
    expect(actions!.textContent).toContain('Export this version');
    expect(actions!.textContent).toContain('Restore this version');
    expect(actions!.querySelectorAll('button')).toHaveLength(2);
  } finally {
    client.clear();
    store.close();
  }
});
