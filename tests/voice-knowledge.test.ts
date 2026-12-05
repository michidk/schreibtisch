import { test, expect } from 'bun:test';
import { mkdtempSync, rmSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRuntime } from '../src/server/api';
import {
  readProviderConfiguration,
  saveProviderConfiguration,
  publicProviderConfiguration,
  taskConnection,
} from '../src/server/ai-providers';
import { transcribeVoice } from '../src/server/voice';
import {
  readKnowledge,
  saveKnowledgeTerms,
  knowledgeContext,
} from '../src/server/document-knowledge';
import { settings } from '../src/server/db/schema';
import { emptyKnowledge, mergeTerms } from '../src/modules/documents/knowledge';

test('provider credentials stay server-side and bound to their destination; voice and knowledge use separate tasks', async () => {
  const previous = process.env.PROVIDER_SECRETS_DIR;
  const directory = mkdtempSync(join(tmpdir(), 'writing-providers-'));
  process.env.PROVIDER_SECRETS_DIR = directory;
  const requests: { path: string; auth: string | null; body: string }[] = [];
  let failRefinement = false;
  let releaseKnowledge: (() => void) | undefined;
  const knowledgeGate = new Promise<void>((resolve) => {
    releaseKnowledge = resolve;
  });
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    async fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === '/v1/audio/transcriptions') {
        const form = await request.formData();
        requests.push({
          path,
          auth: request.headers.get('authorization'),
          body: String(form.get('prompt')),
        });
        expect(form.get('model')).toBe('speech-test');
        expect(form.get('file')).toBeInstanceOf(File);
        return Response.json({ text: 'a free currency system' });
      }
      const body = await request.text();
      requests.push({ path, auth: request.headers.get('authorization'), body });
      const knowledge = body.includes('knowledge-test');
      if (!knowledge && failRefinement)
        return new Response('unavailable', { status: 401 });
      if (knowledge) await knowledgeGate;
      return Response.json({
        id: 'test',
        object: 'chat.completion',
        created: 1,
        model: knowledge ? 'knowledge-test' : 'refine-test',
        choices: [
          {
            index: 0,
            message: {
              role: 'assistant',
              content: knowledge
                ? JSON.stringify({
                    summary: 'An essay about a new currency system.',
                    terms: [
                      {
                        term: 'Free Currency',
                        definition: 'A currency system.',
                        aliases: ['free currency'],
                      },
                      {
                        term: 'NewTerm',
                        definition: 'From the article.',
                        aliases: [],
                      },
                    ],
                  })
                : 'A Free Currency system.',
            },
            finish_reason: 'stop',
          },
        ],
        usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
      });
    },
  });
  const runtime = createRuntime(':memory:');
  try {
    const current = readProviderConfiguration(runtime.store);
    const provider = {
      id: 'test',
      name: 'Test provider',
      protocol: 'chat' as const,
      baseURL: `http://127.0.0.1:${server.port}/v1`,
    };
    const value = {
      ...current.value,
      providers: [provider],
      tasks: { ...current.value.tasks },
    };
    for (const assignment of Object.values(value.tasks))
      assignment.providerId = '';
    value.tasks.transcription = { providerId: 'test', model: 'speech-test' };
    value.tasks.voiceRefinement = { providerId: 'test', model: 'refine-test' };
    value.tasks.distillation = { providerId: 'test', model: 'knowledge-test' };
    let saved = saveProviderConfiguration(runtime.store, {
      revision: current.revision,
      value,
      keys: { test: 'only-a-test-key' },
    });
    expect(saved.credentials.test).toBe(true);
    expect(
      JSON.stringify(publicProviderConfiguration(runtime.store)),
    ).not.toContain('only-a-test-key');
    expect(
      JSON.stringify(runtime.store.db.select().from(settings).all()),
    ).not.toContain('only-a-test-key');
    expect(statSync(join(directory, 'providers.json')).mode & 0o777).toBe(
      0o600,
    );
    expect(readFileSync(join(directory, 'providers.json'), 'utf8')).toContain(
      'only-a-test-key',
    );
    expect(() =>
      saveProviderConfiguration(runtime.store, {
        revision: current.revision,
        value,
        keys: {},
      }),
    ).toThrow('changed elsewhere');
    expect(() =>
      saveProviderConfiguration(runtime.store, {
        revision: saved.revision,
        value: {
          ...value,
          providers: [{ ...provider, baseURL: 'https://other.example/v1' }],
        },
        keys: {},
      }),
    ).toThrow('new API key');
    const document = runtime.store.createDocument('Free Currency');
    const term = {
      id: 'term',
      term: 'Free Currency',
      definition: 'Manual definition',
      aliases: ['free currency'],
      source: 'user' as const,
    };
    saveKnowledgeTerms(runtime.store, document.id, 1, [term]);
    const recording = () => {
      const form = new FormData();
      form.set(
        'audio',
        new Blob(['test audio'], { type: 'audio/webm' }),
        'voice.webm',
      );
      form.set(
        'context',
        JSON.stringify({
          target: 'document',
          before: 'We introduce ',
          after: ' for everyone.',
        }),
      );
      return new Request('http://localhost/voice', {
        method: 'POST',
        body: form,
      });
    };
    expect(
      (await transcribeVoice(runtime.store, document.id, recording())).text,
    ).toBe('a free currency system');
    expect(requests[0]?.body).toContain('Free Currency');
    expect(requests[0]?.auth).toBe('Bearer only-a-test-key');
    saved = saveProviderConfiguration(runtime.store, {
      revision: saved.revision,
      value: { ...value, refineVoice: true },
      keys: {},
    });
    const refined = await transcribeVoice(
      runtime.store,
      document.id,
      recording(),
    );
    expect(refined.text).toBe('A Free Currency system.');
    expect(refined.transcript).toBe('a free currency system');
    expect(refined.refined).toBe(true);
    expect(requests.at(-1)?.body).toContain('We introduce');
    expect(requests.at(-1)?.body).toContain('Manual definition');
    failRefinement = true;
    const fallback = await transcribeVoice(
      runtime.store,
      document.id,
      recording(),
    );
    expect(fallback.text).toBe(fallback.transcript);
    expect(fallback.warning).toContain('preserved');
    // Start a real asynchronous refresh through the API and edit its terms while the model is running.
    const token = process.env.UPSTREAM_TOKEN;
    process.env.UPSTREAM_TOKEN = 'knowledge-test';
    try {
      const response = await runtime.api(
        new Request(
          `https://writing.example/api/documents/${document.id}/knowledge`,
          {
            method: 'POST',
            headers: { 'x-schreibtisch-gate': 'knowledge-test' },
          },
        ),
      );
      expect(response.status).toBe(202);
      const during = readKnowledge(runtime.store, document.id);
      saveKnowledgeTerms(runtime.store, document.id, during.revision, [
        { ...term, definition: 'Edited while refreshing' },
      ]);
      releaseKnowledge?.();
      const deadline = Date.now() + 5000;
      while (
        readKnowledge(runtime.store, document.id).status === 'running' &&
        Date.now() < deadline
      )
        await Bun.sleep(10);
      const result = readKnowledge(runtime.store, document.id);
      expect(result.status).toBe('idle');
      expect(result.summary).toContain('currency');
      expect(result.terms.find((t) => t.id === 'term')?.definition).toBe(
        'Edited while refreshing',
      );
      expect(result.terms.some((t) => t.term === 'NewTerm')).toBe(true);
      expect(knowledgeContext(runtime.store, document.id, true)).toContain(
        'Free Currency',
      );
    } finally {
      if (token === undefined) delete process.env.UPSTREAM_TOKEN;
      else process.env.UPSTREAM_TOKEN = token;
    }
    const disabledTasks = structuredClone(value.tasks);
    for (const assignment of Object.values(disabledTasks))
      assignment.providerId = '';
    saved = saveProviderConfiguration(runtime.store, {
      revision: saved.revision,
      value: { ...value, providers: [], tasks: disabledTasks },
      keys: {},
    });
    expect(
      readFileSync(join(directory, 'providers.json'), 'utf8'),
    ).not.toContain('only-a-test-key');
    expect(() => taskConnection(runtime.store, 'transcription')).toThrow(
      'Configure a provider',
    );
  } finally {
    releaseKnowledge?.();
    await runtime.close();
    await server.stop(true);
    if (previous === undefined) delete process.env.PROVIDER_SECRETS_DIR;
    else process.env.PROVIDER_SECRETS_DIR = previous;
    rmSync(directory, { recursive: true, force: true });
  }
});

test('detected terms preserve manual definitions, deduplicate spelling, and respect removal', () => {
  const current = emptyKnowledge();
  current.terms = [
    {
      id: 'one',
      term: 'Free Currency',
      definition: 'User meaning',
      aliases: [],
      source: 'user',
    },
  ];
  current.dismissedTerms = ['ignored'];
  const result = mergeTerms(current, [
    { term: 'free currency', definition: 'Model meaning', aliases: [] },
    { term: 'Ignored', definition: '', aliases: [] },
    { term: 'NewTerm', definition: 'New', aliases: [] },
  ]);
  expect(result).toHaveLength(2);
  expect(result[0]?.definition).toBe('User meaning');
  expect(result[1]?.source).toBe('detected');
});
