import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { openStore } from '../src/server/store';
import { settings } from '../src/server/db/schema';
import {
  readProviderConfiguration,
  saveProviderConfiguration,
  taskAvailable,
  taskConnection,
} from '../src/server/ai-providers';
import { aiConfigurationSchema } from '../src/modules/ai/config';

function fixture(run: (store: ReturnType<typeof openStore>) => void) {
  const previous = process.env.PROVIDER_SECRETS_DIR;
  const directory = mkdtempSync(join(tmpdir(), 'writing-ai-defaults-'));
  process.env.PROVIDER_SECRETS_DIR = directory;
  const store = openStore(':memory:');
  try {
    const current = readProviderConfiguration(store);
    const value = {
      ...current.value,
      providers: [
        {
          id: 'writing',
          name: 'Writing gateway',
          protocol: 'responses' as const,
          baseURL: 'https://writing.example/v1',
        },
      ],
      tasks: Object.fromEntries(
        Object.keys(current.value.tasks).map((task) => [
          task,
          { providerId: '', model: '' },
        ]),
      ),
    };
    value.tasks.chat = { providerId: 'writing', model: 'shared-text' };
    saveProviderConfiguration(store, {
      revision: current.revision,
      value: aiConfigurationSchema.parse(value),
      keys: { writing: 'test-key' },
    });
    run(store);
  } finally {
    store.close();
    if (previous === undefined) delete process.env.PROVIDER_SECRETS_DIR;
    else process.env.PROVIDER_SECRETS_DIR = previous;
    rmSync(directory, { recursive: true, force: true });
  }
}

test('one writing assignment enables every text feature, but never guesses image or speech models', () => {
  fixture((store) => {
    for (const task of [
      'chat',
      'chatTitle',
      'completion',
      'editing',
      'voiceRefinement',
      'distillation',
    ] as const) {
      expect(taskAvailable(store, task)).toBe(true);
      expect(taskConnection(store, task).model).toBe('shared-text');
    }
    expect(taskAvailable(store, 'image')).toBe(false);
    expect(taskAvailable(store, 'transcription')).toBe(false);
  });
});

test('legacy empty provider assignments inherit even when they retain an old model name', () => {
  fixture((store) => {
    const current = readProviderConfiguration(store);
    current.value.tasks.completion.model = 'old-unassigned-model';
    current.value.tasks.chat.model = 'new-writing-model';
    saveProviderConfiguration(store, { ...current, keys: {} });
    expect(taskConnection(store, 'completion').model).toBe('new-writing-model');
  });
});

test('explicit overrides and disabling a feature are preserved across reloads', () => {
  fixture((store) => {
    const current = readProviderConfiguration(store);
    current.value.tasks.completion = {
      providerId: 'writing',
      model: 'fast-completion',
    };
    current.value.tasks.chatTitle = {
      providerId: '',
      model: '',
      disabled: true,
    };
    saveProviderConfiguration(store, { ...current, keys: {} });
    expect(taskConnection(store, 'completion').model).toBe('fast-completion');
    expect(taskAvailable(store, 'chatTitle')).toBe(false);
    expect(taskConnection(store, 'editing').model).toBe('shared-text');
    expect(
      readProviderConfiguration(store).value.tasks.chatTitle.disabled,
    ).toBe(true);
  });
});

test('legacy configurations without chat titles inherit the shared writing model', () => {
  fixture((store) => {
    const current = readProviderConfiguration(store);
    const legacy = JSON.parse(JSON.stringify(current.value));
    delete legacy.tasks.chatTitle;
    store.db
      .update(settings)
      .set({ value: JSON.stringify(legacy) })
      .where(eq(settings.key, 'ai-providers'))
      .run();
    expect(taskConnection(store, 'chatTitle').model).toBe('shared-text');
  });
});

test('saving an assigned provider without a credential fails before changing configuration', () => {
  fixture((store) => {
    const current = readProviderConfiguration(store);
    current.value.providers.push({
      id: 'missing-key',
      name: 'Missing key',
      protocol: 'chat',
      baseURL: 'https://other.example/v1',
    });
    current.value.tasks.chat.providerId = 'missing-key';
    expect(() =>
      saveProviderConfiguration(store, { ...current, keys: {} }),
    ).toThrow('API key');
    expect(readProviderConfiguration(store).revision).toBe(current.revision);
    expect(taskConnection(store, 'chat').id).toBe('writing');
  });
});

test('voice cleanup and automatic knowledge cannot be enabled without their required features', () => {
  fixture((store) => {
    const current = readProviderConfiguration(store);
    expect(() =>
      saveProviderConfiguration(store, {
        ...current,
        value: { ...current.value, refineVoice: true },
        keys: {},
      }),
    ).toThrow('transcription');
    current.value.tasks.distillation = {
      providerId: '',
      model: '',
      disabled: true,
    };
    expect(() =>
      saveProviderConfiguration(store, {
        ...current,
        value: { ...current.value, automaticKnowledge: true },
        keys: {},
      }),
    ).toThrow('document knowledge');
    expect(readProviderConfiguration(store).revision).toBe(current.revision);
  });
});

test('broken explicit overrides fail rather than silently switching providers', () => {
  fixture((store) => {
    const current = readProviderConfiguration(store);
    current.value.tasks.completion = {
      providerId: 'missing-provider',
      model: 'fast-text',
    };
    expect(() =>
      saveProviderConfiguration(store, { ...current, keys: {} }),
    ).toThrow('Choose a provider and model');
    expect(taskConnection(store, 'completion').model).toBe('shared-text');
  });
});
