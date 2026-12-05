import { describe, expect, test } from 'bun:test';
import { newDocument, sampleDocuments } from '../demo/model';
import {
  createDocumentEditor,
  fromMarkdown,
  toMarkdown,
} from '../src/modules/documents/schema';

describe('ephemeral demo documents', () => {
  test('each session starts with independent sample content', () => {
    const first = sampleDocuments();
    const second = sampleDocuments();
    expect(first.length).toBeGreaterThan(0);
    expect(first[0]?.id).not.toBe(second[0]?.id);
    first[0].title = 'Changed';
    first[0].body.splice(0);
    first[0].notes.push({ id: 'note', text: 'Personal note', quote: '' });
    expect(second[0]?.title).toBe('A place for your next idea');
    expect(second[0]?.body.length).toBeGreaterThan(0);
    expect(second[0]?.notes).toEqual([]);
  });
  test('editable content exports through the real document serializer', () => {
    const document = newDocument(
      'Example',
      '## Heading\n\nSome **bold** text.',
    );
    const editor = createDocumentEditor(document.body);
    editor.tf.insertNodes(
      { type: 'p', children: [{ text: 'An added paragraph.' }] },
      { at: [editor.children.length] },
    );
    const markdown = toMarkdown(editor);
    expect(markdown).toContain('## Heading');
    expect(markdown).toContain('**bold**');
    expect(markdown).toContain('An added paragraph.');
  });
});

import { createPlateEditor } from 'platejs/react';
import {
  BasicBlocksPlugin,
  BasicMarksPlugin,
} from '@platejs/basic-nodes/react';
import * as Y from 'yjs';
import { openSession, sessionPlugin } from '../demo/editor-session';
import { store, createStore, handleRequest } from '../demo/store';
import { documentDetailSchema, projectIndexSchema } from '../src/lib/api';

async function request(
  path: string,
  method = 'GET',
  body?: unknown,
  state = createStore(),
) {
  const response = await handleRequest(
    new URL(`https://demo.example/api/${path}`),
    { method, body: body === undefined ? undefined : JSON.stringify(body) },
    state,
  );
  expect(response.ok).toBe(true);
  return response.json();
}

test('demo uses the real editor binding and keeps edits across document switches without persistence', async () => {
  const document = [...store.documents.values()][0]!;
  const doc = new Y.Doc();
  const editor = createPlateEditor({
    plugins: [
      BasicBlocksPlugin,
      BasicMarksPlugin,
      sessionPlugin(doc, Symbol('test')),
    ],
    skipInitialization: true,
  });
  const callbacks = {
    onStatus: () => {},
    onError: (message: string) => {
      throw new Error(message);
    },
    onConnectionChange: () => {},
  };
  const session = openSession({
    editor,
    doc,
    origin: Symbol('test'),
    documentId: document.id,
    generation: 1,
    callbacks,
  });
  await session.ready;
  expect(toMarkdown(editor)).toContain('Start with a sentence');
  editor.tf.insertNodes(
    { type: 'p', children: [{ text: 'A real editor change.' }] },
    { at: [editor.children.length] },
  );
  await session.flush();
  expect(
    toMarkdown(createDocumentEditor(store.bodies.get(document.id))),
  ).toContain('A real editor change.');
  session.dispose();
  const nextDoc = new Y.Doc();
  const nextEditor = createPlateEditor({
    plugins: [
      BasicBlocksPlugin,
      BasicMarksPlugin,
      sessionPlugin(nextDoc, Symbol('test')),
    ],
    skipInitialization: true,
  });
  const next = openSession({
    editor: nextEditor,
    doc: nextDoc,
    origin: Symbol('test'),
    documentId: document.id,
    generation: 1,
    callbacks,
  });
  await next.ready;
  expect(toMarkdown(nextEditor)).toContain('A real editor change.');
  next.dispose();
});

test('real app contracts support ephemeral documents, notes, references, settings and archive', async () => {
  const state = createStore();
  const index = projectIndexSchema.parse(
    await request('project-index', 'GET', undefined, state),
  );
  const projectId = index.projects[0]!.id;
  const created = documentDetailSchema.parse(
    await request('documents', 'POST', { projectId }, state),
  );
  await request(
    `documents/${created.id}`,
    'PATCH',
    { title: 'An edited title' },
    state,
  );
  const note = await request(
    `documents/${created.id}/notes`,
    'POST',
    { body: '**A note**' },
    state,
  );
  await request(
    `documents/${created.id}/notes/${note.id}`,
    'PATCH',
    { body: 'Changed' },
    state,
  );
  await request(
    `documents/${created.id}/references`,
    'POST',
    { url: 'https://example.com' },
    state,
  );
  const detail = documentDetailSchema.parse(
    await request(`documents/${created.id}`, 'GET', undefined, state),
  );
  expect(detail.title).toBe('An edited title');
  expect(detail.notes[0]?.body).toBe('Changed');
  expect(detail.references[0]?.title).toBe('example.com');
  await request('settings/footer', 'PUT', { value: { words: false } }, state);
  expect(
    (await request('settings/footer', 'GET', undefined, state)).value.words,
  ).toBe(false);
  await request(`documents/${created.id}/archive`, 'POST', {}, state);
  expect(
    (await request('project-index', 'GET', undefined, state)).documents.some(
      (d: { id: string }) => d.id === created.id,
    ),
  ).toBe(false);
  expect(createStore().documents.has(created.id)).toBe(false);
});

test('AI requests fail locally without contacting a provider', async () => {
  const state = createStore();
  const id = [...state.documents.keys()][0]!;
  const response = await handleRequest(
    new URL(`https://demo.example/api/documents/${id}/refine`),
    { method: 'POST', body: '{}' },
    state,
  );
  expect(response.status).toBe(403);
  expect((await response.json()).error).toContain('demo mode');
});

test('demo history checkpoints can be compared, exported and restored through the app contracts', async () => {
  const state = createStore();
  const id = [...state.documents.keys()][0]!;
  const first = await request(`documents/${id}/versions`, 'POST', {}, state);
  expect(first).toHaveLength(1);
  state.bodies.set(id, fromMarkdown('Changed document'));
  const versions = await request(`documents/${id}/versions`, 'POST', {}, state);
  const detail = await request(
    `documents/${id}/versions/${versions[0].id}`,
    'GET',
    undefined,
    state,
  );
  expect(detail.markdown).toContain('Changed document');
  expect(detail.previous.id).toBe(first[0].id);
  const exported = await handleRequest(
    new URL(
      `https://demo.example/api/documents/${id}/versions/${first[0].id}/export`,
    ),
    {},
    state,
  );
  expect(await exported.text()).toContain('Start with a sentence');
  await request(
    `documents/${id}/restore`,
    'POST',
    { versionId: first[0].id },
    state,
  );
  expect(state.documents.get(id)?.generation).toBe(2);
  expect(toMarkdown(createDocumentEditor(state.bodies.get(id)))).toContain(
    'Start with a sentence',
  );
});

test('demo supports tag assignment and reference note editing with the production schemas', async () => {
  const state = createStore();
  const index = projectIndexSchema.parse(
    await request('project-index', 'GET', undefined, state),
  );
  const created = documentDetailSchema.parse(
    await request(
      'documents',
      'POST',
      { projectId: index.projects[0]!.id },
      state,
    ),
  );
  const tags = await request(
    `documents/${created.id}/tags`,
    'GET',
    undefined,
    state,
  );
  expect(tags.assignments).toHaveLength(1);
  const reference = await request(
    `documents/${created.id}/references`,
    'POST',
    { url: 'https://example.com', title: '' },
    state,
  );
  const edited = await request(
    `documents/${created.id}/references/${reference.id}`,
    'PATCH',
    { notes: '**Markdown notes**' },
    state,
  );
  expect(edited.notes).toBe('**Markdown notes**');
  expect(edited.title).toBe('example.com');
});

test('closing an initializing demo editor preserves its sample content', async () => {
  const document = [...store.documents.values()][0]!;
  const before = structuredClone(store.bodies.get(document.id));
  const doc = new Y.Doc();
  const editor = createPlateEditor({
    plugins: [BasicBlocksPlugin, sessionPlugin(doc, Symbol('test'))],
    skipInitialization: true,
  });
  const session = openSession({
    editor,
    doc,
    origin: Symbol('test'),
    documentId: document.id,
    generation: 1,
    callbacks: {
      onStatus: () => {},
      onError: () => {},
      onConnectionChange: () => {},
    },
  });
  session.dispose();
  await session.ready;
  expect(store.bodies.get(document.id)).toEqual(before);
});
