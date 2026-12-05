import { test, expect } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createRuntime } from '../src/server/api';
import {
  readProviderConfiguration,
  saveProviderConfiguration,
} from '../src/server/ai-providers';
import { readWritingStyle } from '../src/server/writing-style';
import { instructionGenerationSchema } from '../src/modules/settings/instruction-generation';
import type { StyleTarget } from '../src/modules/settings/writing-style';

test('instruction generation uses the editing provider, separates use cases, and never saves settings', async () => {
  const previous = {
    secrets: process.env.PROVIDER_SECRETS_DIR,
    token: process.env.UPSTREAM_TOKEN,
    auth: process.env.AUTH_MODE,
  };
  const directory = mkdtempSync(join(tmpdir(), 'writing-generation-'));
  process.env.PROVIDER_SECRETS_DIR = directory;
  process.env.UPSTREAM_TOKEN = 'generation-test';
  process.env.AUTH_MODE = 'upstream';
  const requests: string[] = [];
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    async fetch(request) {
      requests.push(await request.text());
      return Response.json({
        id: 'test',
        object: 'chat.completion',
        created: 1,
        model: 'instruction-test',
        choices: [
          {
            index: 0,
            message: {
              role: 'assistant',
              content: '  ## Guidance\n- Preserve the author’s voice.  ',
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
    const config = readProviderConfiguration(runtime.store);
    for (const assignment of Object.values(config.value.tasks))
      assignment.providerId = '';
    saveProviderConfiguration(runtime.store, {
      revision: config.revision,
      value: {
        ...config.value,
        providers: [
          {
            id: 'generation',
            name: 'Test',
            protocol: 'chat',
            baseURL: `http://127.0.0.1:${server.port}/v1`,
          },
        ],
        tasks: config.value.tasks,
      },
      keys: { generation: 'not-a-real-key' },
    });
    const configured = readProviderConfiguration(runtime.store);
    saveProviderConfiguration(runtime.store, {
      revision: configured.revision,
      value: {
        ...configured.value,
        tasks: {
          ...configured.value.tasks,
          editing: { providerId: 'generation', model: 'instruction-test' },
        },
      },
      keys: {},
    });
    const document = runtime.store.createDocument();
    const targets: StyleTarget[] = [
      { scope: 'global' },
      { scope: 'project', id: document.projectId },
      { scope: 'document', id: document.id },
    ];
    const call = (body: unknown, authenticated = true) =>
      runtime.api(
        new Request('http://localhost/api/generate-instructions', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(authenticated
              ? { 'x-schreibtisch-gate': 'generation-test' }
              : {}),
          },
          body: JSON.stringify(body),
        }),
      );
    for (const target of targets) {
      for (const kind of ['instructions', 'writing-style']) {
        const response = await call({
          kind,
          target,
          brief: 'Be precise and conversational.',
          existing: 'Keep my technical terminology.',
        });
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({
          text: '## Guidance\n- Preserve the author’s voice.',
        });
        expect(readWritingStyle(runtime.store, target).specification).toBe('');
      }
    }
    expect(runtime.store.getDocument(document.id).instructions).toBe('');
    expect(runtime.store.getDocument(document.id).revision).toBe(
      document.revision,
    );
    expect(requests).toHaveLength(6);
    expect(requests[0]).toContain('research and source preferences');
    expect(requests[1]).toContain('sentence rhythm');
    expect(requests[2]).toContain('document rules take precedence');
    expect(requests[4]).toContain('take precedence over conflicting inherited');
    expect(
      requests.every(
        (body) =>
          body.includes('instruction-test') &&
          body.includes('Keep my technical terminology.'),
      ),
    ).toBe(true);
    expect(
      (
        await call(
          { kind: 'instructions', target: targets[0], brief: 'Help' },
          false,
        )
      ).status,
    ).toBe(401);
    expect(
      (await call({ kind: 'instructions', target: targets[0], brief: ' ' }))
        .status,
    ).toBe(400);
    expect(
      (
        await call({
          kind: 'instructions',
          target: { scope: 'project', id: 'missing' },
          brief: 'Help',
        })
      ).status,
    ).toBe(404);
    expect(requests).toHaveLength(6);
    expect(
      instructionGenerationSchema.safeParse({
        kind: 'other',
        target: targets[0],
        brief: 'Help',
      }).success,
    ).toBe(false);
  } finally {
    await runtime.close();
    server.stop(true);
    for (const [key, value] of Object.entries({
      PROVIDER_SECRETS_DIR: previous.secrets,
      UPSTREAM_TOKEN: previous.token,
      AUTH_MODE: previous.auth,
    })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(directory, { recursive: true, force: true });
  }
});
