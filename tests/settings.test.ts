import { test, expect } from 'bun:test';
import { createRuntime } from '../src/server/api';
import {
  writingGuidance,
  readAISettings,
  mergeWritingInstructions,
} from '../src/server/settings';
import { globalSettingsSchema } from '../src/modules/settings/schema';
import { projectSchema } from '../src/lib/api';

test('projects organize documents and all instruction scopes combine in precedence order', async () => {
  const previous = process.env.UPSTREAM_TOKEN;
  process.env.UPSTREAM_TOKEN = 'settings-test';
  const runtime = createRuntime(':memory:');
  const call = (path: string, method = 'GET', body?: unknown) =>
    runtime.api(
      new Request(`https://writing.example${path}`, {
        method,
        headers: {
          'x-schreibtisch-gate': 'settings-test',
          origin: 'https://writing.example',
          'content-type': 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
  try {
    expect(
      (
        await call('/api/instructions', 'PUT', {
          value: 'Global voice',
          revision: 1,
        })
      ).status,
    ).toBe(200);
    const created = await call('/api/projects', 'POST', { name: 'Blog posts' });
    expect(created.status).toBe(201);
    const project = projectSchema.parse(await created.json());
    expect(
      (
        await call(`/api/projects/${project.id}`, 'PATCH', {
          name: 'Essays',
          instructions: 'Project audience',
          revision: 1,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await call(`/api/projects/${project.id}`, 'PATCH', {
          instructions: 'Stale',
          revision: 1,
        })
      ).status,
    ).toBe(409);
    const document = runtime.store.createDocument('Article', project.id);
    runtime.store.updateDocument(document.id, document.revision, {
      instructions: 'Document goal',
    });
    const prompt = writingGuidance(runtime.store, document.id);
    expect(prompt).toContain('Global voice');
    expect(prompt).toContain('Project audience');
    expect(prompt).toContain('Document goal');
    expect(prompt.indexOf('Global voice')).toBeLessThan(
      prompt.indexOf('Project audience'),
    );
    expect(prompt.indexOf('Project audience')).toBeLessThan(
      prompt.indexOf('Document goal'),
    );
    expect(prompt).toContain('document guidance takes precedence over both');
    const current = runtime.store.getDocument(document.id);
    runtime.store.updateDocument(document.id, current.revision, {
      projectId: 'default',
    });
    expect(writingGuidance(runtime.store, document.id)).not.toContain(
      'Project audience',
    );
    expect(writingGuidance(runtime.store, document.id)).toContain(
      'Global voice',
    );
    expect(
      runtime.store.listDocuments().find((item) => item.id === document.id)
        ?.projectId,
    ).toBe('default');
    expect(() =>
      runtime.store.createDocument('Bad project', 'missing'),
    ).toThrow('Project not found');
    const response = globalSettingsSchema.parse(
      await (await call('/api/settings')).json(),
    );
    expect(response.instructions.value).toBe('Global voice');
    const value = {
      chatModel: 'test-chat',
      completionModel: 'test-inline',
      imageModel: 'test-image',
    };
    expect(
      (
        await call('/api/settings/ai', 'PUT', {
          revision: response.ai.revision,
          value,
        })
      ).status,
    ).toBe(200);
    expect(readAISettings(runtime.store).value).toEqual(value);
    expect(
      (
        await call('/api/settings/ai', 'PUT', {
          revision: response.ai.revision,
          value,
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await call('/api/settings/ai', 'PUT', {
          revision: response.ai.revision + 1,
          value: { ...value, chatModel: '' },
        })
      ).status,
    ).toBe(400);
    expect(
      mergeWritingInstructions({ global: '', project: '', document: '' }),
    ).toBe('');
  } finally {
    await runtime.close();
    if (previous === undefined) delete process.env.UPSTREAM_TOKEN;
    else process.env.UPSTREAM_TOKEN = previous;
  }
});
