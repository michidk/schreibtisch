import { expect, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseHTML } from 'linkedom';
import { Chat } from '../src/routes/-components/chat-pane';
import { TooltipProvider } from '../src/components/ui/tooltip';
import { documentDetailSchema } from '../src/lib/api';
import { openStore } from '../src/server/store';
import { conversations, runs } from '../src/server/db/schema';

test('chat renders queued message previews and accessible steering, ordering and cancellation actions', () => {
  const store = openStore(':memory:');
  const client = new QueryClient();
  try {
    const draft = store.createDocument('Queue rendering');
    const conversation = {
      id: 'chat',
      documentId: draft.id,
      title: 'Chat',
      titleSource: 'manual' as const,
      createdAt: 1,
    };
    store.db.insert(conversations).values(conversation).run();
    for (const [index, input] of [
      'First **queued** message',
      'Second queued message',
    ].entries())
      store.db
        .insert(runs)
        .values({
          id: `run-${index}`,
          conversationId: conversation.id,
          documentId: draft.id,
          generation: draft.generation,
          status: 'queued',
          input,
          createdAt: index,
          updatedAt: index,
        })
        .run();
    store.db
      .insert(runs)
      .values({
        id: 'steered',
        conversationId: conversation.id,
        documentId: draft.id,
        generation: draft.generation,
        status: 'cancelled',
        input: 'Original task',
        output: 'Preserved partial reply',
        error: 'Interrupted by a steering message',
        createdAt: -1,
        updatedAt: -1,
      })
      .run();
    const document = documentDetailSchema.parse({
      ...store.getDocument(draft.id),
      conversations: [conversation],
      assets: [],
    });
    client.setQueryData(['chat', conversation.id], {
      conversation,
      messages: [
        {
          id: 'partial',
          conversationId: conversation.id,
          role: 'assistant',
          content: 'Preserved partial reply',
          createdAt: 1,
        },
      ],
      runs: store.db.select().from(runs).all(),
    });
    const html = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <Chat
            document={document}
            passages={[]}
            setPassages={() => {}}
            aiAvailable
            flush={async () => {}}
            getEditorContext={() => undefined}
            onError={() => {}}
            invalidate={() => {}}
            onProposeChanges={() => {}}
            onHighlightText={() => {}}
          />
        </TooltipProvider>
      </QueryClientProvider>,
    );
    const page = parseHTML(`<html><body>${html}</body></html>`).document;
    const queue = page.querySelector('section[aria-label="Queued messages"]')!;
    expect(queue).not.toBeNull();
    expect(queue.textContent).toContain('Queued messages (2)');
    expect(queue.querySelector('strong')?.textContent).toBe('queued');
    const items = queue.querySelectorAll('li');
    expect(items).toHaveLength(2);
    expect(items[0]!.textContent).toContain('First queued message');
    expect(items[1]!.textContent).toContain('Second queued message');
    expect(
      queue
        .querySelector('[aria-label="Move queued message 1 up"]')
        ?.hasAttribute('disabled'),
    ).toBe(true);
    expect(
      queue
        .querySelector('[aria-label="Move queued message 2 down"]')
        ?.hasAttribute('disabled'),
    ).toBe(true);
    expect(
      queue
        .querySelector('[aria-label="Move queued message 1 down"]')
        ?.hasAttribute('disabled'),
    ).toBe(false);
    expect(
      queue
        .querySelector('[aria-label="Move queued message 2 up"]')
        ?.hasAttribute('disabled'),
    ).toBe(false);
    expect(
      queue.querySelectorAll('[aria-label^="Cancel queued message"]'),
    ).toHaveLength(2);
    expect(
      [...queue.querySelectorAll('button')].filter(
        (button) => button.textContent === 'Send as steer',
      ),
    ).toHaveLength(2);
    expect(queue.querySelector('button button')).toBeNull();
    expect(page.querySelector('[aria-label="Stop run"]')).toBeNull();
    expect(
      page.body.textContent?.match(/Preserved partial reply/g),
    ).toHaveLength(1);
  } finally {
    client.clear();
    store.close();
  }
});
