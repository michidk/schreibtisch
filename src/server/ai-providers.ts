import { createOpenAI } from '@ai-sdk/openai';
import { createAnthropic } from '@ai-sdk/anthropic';
import { eq } from 'drizzle-orm';
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  renameSync,
  existsSync,
} from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { z } from 'zod';
import { settings } from './db/schema';
import { AppError, type Store } from './store';
import { readAISettings } from './settings';
import {
  aiConfigurationSchema,
  providerSchema,
  taskAssignment,
  taskNames,
  type AITask,
  type AIConfiguration,
  type saveAIConfigurationSchema,
} from '../modules/ai/config';
const key = 'ai-providers';
const secretsDirectory = () =>
  process.env.PROVIDER_SECRETS_DIR ??
  join(homedir(), '.config', 'schreibtisch');
function secrets() {
  const path = join(secretsDirectory(), 'providers.json');
  return existsSync(path)
    ? z
        .record(
          z.string(),
          z.object({ baseURL: z.string(), apiKey: z.string() }),
        )
        .parse(JSON.parse(readFileSync(path, 'utf8')))
    : {};
}
function credential(provider: z.infer<typeof providerSchema>) {
  const saved = secrets()[provider.id];
  if (saved?.baseURL === provider.baseURL) return saved.apiKey;
  if (provider.id === 'managed' && provider.baseURL === process.env.AI_BASE_URL)
    return process.env.AI_API_KEY;
  return undefined;
}

export function readProviderConfiguration(store: Store) {
  let row = store.db.select().from(settings).where(eq(settings.key, key)).get();
  if (!row) {
    const models = readAISettings(store).value;
    const assignment = (model: string) => ({ providerId: 'managed', model });
    const value: AIConfiguration = {
      providers: process.env.AI_BASE_URL
        ? [
            {
              id: 'managed',
              name: 'Existing writing provider',
              protocol: 'responses',
              baseURL: process.env.AI_BASE_URL,
            },
          ]
        : [],
      tasks: {
        chat: assignment(models.chatModel),
        chatTitle: { providerId: '', model: '' },
        completion: assignment(models.completionModel),
        editing: assignment(models.chatModel),
        image: assignment(models.imageModel),
        transcription: { providerId: '', model: 'gpt-4o-mini-transcribe' },
        voiceRefinement: assignment(models.chatModel),
        distillation: assignment(models.chatModel),
      },
      refineVoice: false,
      automaticKnowledge: false,
    };
    if (!value.providers.length)
      for (const task of Object.values(value.tasks)) task.providerId = '';
    store.db
      .insert(settings)
      .values({ key, value: JSON.stringify(value) })
      .onConflictDoNothing()
      .run();
    row = store.db.select().from(settings).where(eq(settings.key, key)).get()!;
  }
  return {
    value: aiConfigurationSchema.parse(JSON.parse(row.value)),
    revision: row.revision,
  };
}
export function publicProviderConfiguration(store: Store) {
  const config = readProviderConfiguration(store);
  return {
    ...config,
    credentials: Object.fromEntries(
      config.value.providers.map((provider) => [
        provider.id,
        !!credential(provider),
      ]),
    ),
  };
}
export function saveProviderConfiguration(
  store: Store,
  input: z.infer<typeof saveAIConfigurationSchema>,
) {
  const current = readProviderConfiguration(store);
  if (current.revision !== input.revision)
    throw new AppError(
      409,
      'AI configuration changed elsewhere. Reload before saving.',
    );
  const ids = new Set(input.value.providers.map((provider) => provider.id));
  if (ids.size !== input.value.providers.length)
    throw new AppError(400, 'Provider identifiers must be unique.');
  for (const task of taskNames) {
    const assignment = taskAssignment(input.value, task);
    if (!assignment.providerId) continue;
    const provider = input.value.providers.find(
      (provider) => provider.id === assignment.providerId,
    );
    if (!provider || !assignment.model)
      throw new AppError(400, `Choose a provider and model for ${task}.`);
    if (
      ['image', 'transcription'].includes(task) &&
      provider.protocol === 'anthropic'
    )
      throw new AppError(
        400,
        'Images and transcription require an OpenAI-compatible provider.',
      );
  }
  if (
    input.value.refineVoice &&
    (!taskAssignment(input.value, 'transcription').providerId ||
      !taskAssignment(input.value, 'voiceRefinement').providerId)
  )
    throw new AppError(
      400,
      'Configure transcription and a writing model before enabling voice cleanup.',
    );
  if (
    input.value.automaticKnowledge &&
    !taskAssignment(input.value, 'distillation').providerId
  )
    throw new AppError(
      400,
      'Configure a document knowledge model before enabling automatic refresh.',
    );
  const savedSecrets = secrets();
  for (const provider of input.value.providers) {
    const previous = current.value.providers.find(
      (item) => item.id === provider.id,
    );
    if (
      previous &&
      previous.baseURL !== provider.baseURL &&
      !input.keys[provider.id]
    )
      throw new AppError(
        400,
        'Enter a new API key when changing a provider address.',
      );
    if (
      taskNames.some(
        (task) => taskAssignment(input.value, task).providerId === provider.id,
      ) &&
      !input.keys[provider.id] &&
      !credential(provider)
    )
      throw new AppError(400, `Enter an API key for ${provider.name}.`);
    if (input.keys[provider.id])
      savedSecrets[provider.id] = {
        baseURL: provider.baseURL,
        apiKey: input.keys[provider.id]!,
      };
  }
  for (const id of Object.keys(savedSecrets))
    if (!ids.has(id)) delete savedSecrets[id];
  if (
    Object.values(input.keys).some(Boolean) ||
    existsSync(join(secretsDirectory(), 'providers.json'))
  ) {
    const directory = secretsDirectory();
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const temporary = join(directory, `providers-${crypto.randomUUID()}.tmp`);
    writeFileSync(temporary, JSON.stringify(savedSecrets), { mode: 0o600 });
    renameSync(temporary, join(directory, 'providers.json'));
  }
  store.db
    .update(settings)
    .set({ value: JSON.stringify(input.value), revision: input.revision + 1 })
    .where(eq(settings.key, key))
    .run();
  store.emit('settings', null);
  return publicProviderConfiguration(store);
}
export function taskConnection(store: Store, task: AITask) {
  const config = readProviderConfiguration(store).value;
  const assignment = taskAssignment(config, task);
  const provider = config.providers.find(
    (provider) => provider.id === assignment.providerId,
  );
  const apiKey = provider && credential(provider);
  if (!provider || !apiKey || !assignment.model)
    throw new AppError(
      503,
      `Configure a provider, API key, and model for ${task} in Global settings.`,
    );
  return { ...provider, apiKey, model: assignment.model };
}
export function taskAvailable(store: Store, task: AITask) {
  try {
    taskConnection(store, task);
    return true;
  } catch {
    return false;
  }
}
export function taskModel(store: Store, task: AITask) {
  const provider = taskConnection(store, task);
  if (provider.protocol === 'anthropic')
    return createAnthropic({
      baseURL: provider.baseURL,
      apiKey: provider.apiKey,
    })(provider.model);
  const openai = createOpenAI({
    baseURL: provider.baseURL,
    apiKey: provider.apiKey,
  });
  return provider.protocol === 'chat'
    ? openai.chat(provider.model)
    : openai.responses(provider.model);
}
