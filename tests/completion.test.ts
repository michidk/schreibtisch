import { expect, test } from 'bun:test';
import { createPlateEditor } from 'platejs/react';
import { CopilotPlugin } from '@platejs/ai/react';
import { MarkdownPlugin } from '@platejs/markdown';
import {
  writingCopilot,
  completionContext,
} from '../src/modules/documents/completion';

const waitFor = async (condition: () => boolean) => {
  const deadline = Date.now() + 3000;
  while (!condition()) {
    if (Date.now() > deadline)
      throw new Error('Timed out waiting for completion');
    await Bun.sleep(5);
  }
};

function editorFor(endpoint: string, errors: string[]) {
  const editor = createPlateEditor({
    plugins: [
      MarkdownPlugin,
      writingCopilot({
        endpoint,
        enabled: () => true,
        onError: (message) => errors.push(message),
      }),
    ],
    value: [
      { type: 'p', id: 'paragraph', children: [{ text: 'Write' }] },
      { type: 'p', id: 'next', children: [{ text: 'Following paragraph.' }] },
    ],
  });
  editor.tf.select({ path: [0, 0], offset: 5 });
  return editor;
}

test('ghost text streams before response ends, follows matching typing, and stays out of saved text until accepted', async () => {
  const gate = { release: () => {} };
  let requests = 0;
  let body: unknown;
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      requests++;
      body = await request.json();
      return new Response(
        new ReadableStream({
          async start(controller) {
            controller.enqueue(new TextEncoder().encode('a little'));
            await new Promise<void>((resolve) => {
              gate.release = resolve;
            });
            controller.enqueue(new TextEncoder().encode(' further.'));
            controller.close();
          },
        }),
        { headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
      );
    },
  });
  const errors: string[] = [];
  const editor = editorFor(String(server.url), errors);
  try {
    const pending = editor.getApi(CopilotPlugin).copilot.triggerSuggestion();
    await waitFor(
      () => editor.getOptions(CopilotPlugin).suggestionText === ' a little',
    );
    expect(editor.getOptions(CopilotPlugin).isLoading).toBe(true);
    expect(editor.api.string([0])).toBe('Write');
    expect(body).toEqual({ prompt: 'Write', suffix: '\nFollowing paragraph.' });
    editor.tf.insertText(' a');
    expect(editor.getOptions(CopilotPlugin).suggestionText).toBe(' little');
    gate.release();
    await pending;
    expect(editor.getOptions(CopilotPlugin).suggestionText).toBe(
      ' little further.',
    );
    expect(editor.api.string([0])).toBe('Write a');
    editor.getApi(CopilotPlugin).copilot.reject();
    // A compatible completion is reused without another request.
    await editor.getApi(CopilotPlugin).copilot.triggerSuggestion();
    expect(requests).toBe(1);
    expect(editor.getOptions(CopilotPlugin).suggestionText).toBe(
      ' little further.',
    );
    editor.getTransforms(CopilotPlugin).copilot.accept();
    expect(editor.api.string([0])).toBe('Write a little further.');
    expect(errors).toEqual([]);
  } finally {
    gate.release();
    editor.getApi(CopilotPlugin).copilot.stop();
    await server.stop(true);
  }
});

test('new typing cancels debounce and stale streaming responses cannot overwrite a newer completion', async () => {
  const gates: Array<() => void> = [];
  let requests = 0;
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      await request.json();
      const number = ++requests;
      return new Response(
        new ReadableStream({
          async start(controller) {
            await new Promise<void>((resolve) => gates.push(resolve));
            controller.enqueue(
              new TextEncoder().encode(
                number === 1 ? 'stale text' : 'fresh text',
              ),
            );
            controller.close();
          },
        }),
        { headers: { 'Content-Type': 'text/plain' } },
      );
    },
  });
  const errors: string[] = [];
  const editor = editorFor(String(server.url), errors);
  const copilot = editor.getApi(CopilotPlugin).copilot;
  try {
    const cancelled = copilot.triggerSuggestion();
    copilot.reject();
    await cancelled;
    expect(requests).toBe(0);
    const old = copilot.triggerSuggestion();
    await waitFor(() => requests === 1);
    editor.tf.insertText(' something');
    const fresh = copilot.triggerSuggestion();
    await waitFor(() => requests === 2);
    gates[1]!();
    await fresh;
    gates[0]!();
    await old;
    expect(editor.getOptions(CopilotPlugin).suggestionText).toBe(' fresh text');
    expect(editor.getOptions(CopilotPlugin).isLoading).toBe(false);
    expect(errors).toEqual([]);
  } finally {
    copilot.stop();
    for (const release of gates) release();
    await server.stop(true);
  }
});

test('completion context preserves trailing spaces without Markdown escaping', () => {
  const editor = editorFor('http://unused', []);
  editor.tf.insertText(' ');
  expect(completionContext(editor)).toEqual({
    prefix: 'Write ',
    suffix: '\nFollowing paragraph.',
  });
});
