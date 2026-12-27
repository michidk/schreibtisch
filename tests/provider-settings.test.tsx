import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { parseHTML } from 'linkedom';
import { ProviderSettings } from '../src/components/provider-settings';
import { TooltipProvider } from '../src/components/ui/tooltip';
import { publicAIConfigurationSchema } from '../src/modules/ai/config';

function renderSetup(media: boolean) {
  const assignment = { providerId: '', model: '' };
  const config = publicAIConfigurationSchema.parse({
    revision: 1,
    credentials: { writing: true },
    value: {
      providers: [
        {
          id: 'writing',
          name: 'Writing gateway',
          protocol: 'responses',
          baseURL: 'https://writing.example/v1',
        },
      ],
      tasks: {
        chat: { providerId: 'writing', model: 'shared-text' },
        chatTitle: assignment,
        completion: assignment,
        editing: assignment,
        image: media
          ? { providerId: 'writing', model: 'image-model' }
          : assignment,
        transcription: media
          ? { providerId: 'writing', model: 'speech-model' }
          : assignment,
        voiceRefinement: assignment,
        distillation: assignment,
      },
      refineVoice: false,
      automaticKnowledge: false,
    },
  });
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity } },
  });
  client.setQueryData(['ai-providers'], config);
  try {
    return parseHTML(
      renderToStaticMarkup(
        <QueryClientProvider client={client}>
          <TooltipProvider>
            <ProviderSettings />
          </TooltipProvider>
        </QueryClientProvider>,
      ),
    ).document;
  } finally {
    client.clear();
  }
}

test('AI setup presents three primary model choices and keeps writing overrides optional', () => {
  const document = renderSetup(true);
  const visibleModels = Array.from(
    document.querySelectorAll('input[aria-label$=" model"]'),
  ).filter((input) => !input.closest('[hidden]'));
  expect(visibleModels).toHaveLength(3);
  expect(
    document
      .querySelector('[aria-controls="writing-model-overrides"]')
      ?.getAttribute('aria-expanded'),
  ).toBe('false');
  expect(document.querySelector('[role="status"]')?.textContent).toContain(
    'Every enabled feature',
  );
  const completion = document.querySelector(
    'input[aria-label="Autocomplete model"]',
  );
  expect(completion?.hasAttribute('disabled')).toBe(true);
  expect(completion?.getAttribute('placeholder')).toBe('shared-text');
  expect(document.querySelectorAll('select')).toHaveLength(0);
});

test('missing media configuration is visible without incorrectly disabling inherited writing features', () => {
  const document = renderSetup(false);
  const status = document.querySelector('[role="status"]')?.textContent;
  expect(status).toContain('Image generation');
  expect(status).toContain('Voice transcription');
  expect(status).not.toContain('Autocomplete');
  const voice = document.querySelectorAll('input[type="checkbox"]')[0];
  expect(voice?.hasAttribute('disabled')).toBe(true);
});
