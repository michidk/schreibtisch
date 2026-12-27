import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseHTML } from 'linkedom';
import { ConversationList } from '../src/components/conversation-picker';
import { TooltipProvider } from '../src/components/ui/tooltip';

test('conversation picker gives every chat a separate named delete button without nested actions', () => {
  const conversations = [
    { id: 'one', title: 'Chat one' },
    { id: 'two', title: 'A very long conversation title '.repeat(20) },
  ];
  const html = renderToStaticMarkup(
    <TooltipProvider>
      <ConversationList
        conversations={conversations}
        value="one"
        onSelect={() => {}}
        onDelete={() => {}}
      />
    </TooltipProvider>,
  );
  const page = parseHTML(`<html><body>${html}</body></html>`).document;
  expect(page.querySelectorAll('li')).toHaveLength(2);
  expect(page.querySelectorAll('button')).toHaveLength(4);
  expect(page.querySelector('button button')).toBeNull();
  expect(page.querySelector('button[aria-current="true"]')?.textContent).toBe(
    'Chat one',
  );
  for (const conversation of conversations) {
    const button = [...page.querySelectorAll('button')].find(
      (item) =>
        item.getAttribute('aria-label') ===
        `Delete conversation: ${conversation.title}`,
    );
    expect(button).toBeDefined();
    expect(button?.hasAttribute('disabled')).toBe(false);
  }
});

test('conversation deletion controls are disabled while a request is pending', () => {
  const html = renderToStaticMarkup(
    <TooltipProvider>
      <ConversationList
        conversations={[{ id: 'one', title: 'Chat one' }]}
        value="one"
        disabled
        onSelect={() => {}}
        onDelete={() => {}}
      />
    </TooltipProvider>,
  );
  const page = parseHTML(`<html><body>${html}</body></html>`).document;
  expect(page.querySelectorAll('button[disabled]')).toHaveLength(2);
});
