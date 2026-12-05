import { test, expect } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRuntime } from '../src/server/api';
import { openStore } from '../src/server/store';
import { deleteProject } from '../src/server/projects';
import { bindDocument } from '../src/modules/documents/binding';
import { captureChatPassage } from '../src/modules/documents/chat-passage';
import { resolveNoteAnchor } from '../src/modules/documents/note-anchor';
import { projectIndexSchema, projectSchema } from '../src/lib/api';

test('starter project can be deleted without returning on restart', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'schreibtisch-projects-'));
  const path = join(directory, 'test.sqlite');
  let store = openStore(path);
  try {
    const project = store.db.query.projects.findFirst().sync();
    expect(project?.name).toBe('My writing');
    deleteProject(store, project!.id, project!.revision);
    expect(store.db.query.projects.findMany().sync()).toHaveLength(0);
    store.close();
    store = openStore(path);
    expect(store.db.query.projects.findMany().sync()).toHaveLength(0);
    expect(() => store.createDocument()).toThrow('Create or restore a project');
  } finally {
    store.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('project lifecycle preserves documents and history, blocks nonempty deletion and rejects stale clients', async () => {
  const previous = process.env.UPSTREAM_TOKEN;
  process.env.UPSTREAM_TOKEN = 'projects-test';
  const runtime = createRuntime(':memory:');
  const call = (
    path: string,
    method = 'GET',
    body?: unknown,
    authenticated = true,
  ) =>
    runtime.api(
      new Request(`https://writing.example${path}`, {
        method,
        headers: {
          ...(authenticated ? { 'x-schreibtisch-gate': 'projects-test' } : {}),
          origin: 'https://writing.example',
          'content-type': 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
  try {
    const initial = projectIndexSchema.parse(
      await (await call('/api/project-index')).json(),
    );
    const starter = initial.projects[0]!;
    expect(
      (
        await call(`/api/projects/${starter.id}`, 'PATCH', {
          name: 'Essays',
          revision: starter.revision,
        })
      ).status,
    ).toBe(200);
    const active = runtime.store.createDocument('Article');
    const independentlyArchived = runtime.store.createDocument('Older article');
    runtime.store.archive(independentlyArchived.id);
    await runtime.sync.edit({
      id: active.id,
      generation: 1,
      mode: 'append',
      markdown: 'Writing that must survive.',
      operationId: crypto.randomUUID(),
    });
    const connection = await runtime.sync.openDocument(active.id, 1);
    const binding = bindDocument(connection.document!);
    try {
      const last = binding.editor.children.length - 1;
      const anchor = captureChatPassage(binding.editor, active.id, 1, {
        anchor: { path: [last, 0], offset: 0 },
        focus: { path: [last, 0], offset: 7 },
      });
      runtime.store.createNote(active.id, {
        id: crypto.randomUUID(),
        title: '',
        body: 'Keep this attached',
        anchor,
      });
    } finally {
      binding.disconnect();
      await connection.disconnect();
    }
    const before = await runtime.sync.read(active.id, 1);
    expect(
      (await call(`/api/projects/${starter.id}`, 'DELETE', { revision: 2 }))
        .status,
    ).toBe(409);
    expect(
      (
        await call(`/api/projects/${starter.id}/archive`, 'POST', {
          revision: 1,
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await call(
          `/api/projects/${starter.id}/archive`,
          'POST',
          { revision: 2 },
          false,
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await call(`/api/projects/${starter.id}/archive`, 'POST', {
          revision: 2,
        })
      ).status,
    ).toBe(200);
    const archived = projectIndexSchema.parse(
      await (await call('/api/project-index')).json(),
    );
    expect(archived.documents).toHaveLength(0);
    expect(archived.projects[0]).toMatchObject({
      name: 'Essays',
      archived: true,
      documentCount: 2,
      revision: 3,
    });
    expect(runtime.store.row(active.id).archived).toBe(true);
    expect(runtime.store.listVersions(active.id).length).toBeGreaterThan(1);
    expect(() => runtime.store.createDocument('Blocked', starter.id)).toThrow(
      'Restore the project',
    );
    expect(() =>
      runtime.store.updateDocument(
        active.id,
        runtime.store.row(active.id).revision,
        { title: 'Blocked' },
      ),
    ).toThrow('Document is archived');
    expect(
      (
        await call(
          `/api/documents/${independentlyArchived.id}/unarchive`,
          'POST',
          {},
        )
      ).status,
    ).toBe(409);
    expect(
      (await call(`/api/projects/${starter.id}`, 'DELETE', { revision: 3 }))
        .status,
    ).toBe(409);
    expect(
      (
        await call(`/api/projects/${starter.id}/unarchive`, 'POST', {
          revision: 3,
        })
      ).status,
    ).toBe(200);
    const restored = projectIndexSchema.parse(
      await (await call('/api/project-index')).json(),
    );
    expect(restored.documents.map((document) => document.id)).toEqual([
      active.id,
    ]);
    expect(runtime.store.row(independentlyArchived.id).archived).toBe(true);
    expect((await runtime.sync.read(active.id, 2)).markdown).toBe(
      before.markdown,
    );
    await expect(runtime.sync.read(active.id, 1)).rejects.toThrow(
      'Document changed or archived',
    );
    const restoredConnection = await runtime.sync.openDocument(active.id, 2);
    const restoredBinding = bindDocument(restoredConnection.document!);
    try {
      const note = runtime.store.getDocument(active.id).notes[0]!;
      expect(note.anchor?.generation).toBe(2);
      expect(
        resolveNoteAnchor(restoredBinding.editor, note.anchor!, active.id, 2),
      ).not.toBeNull();
    } finally {
      restoredBinding.disconnect();
      await restoredConnection.disconnect();
    }
    const other = projectSchema.parse(
      await (
        await call('/api/projects', 'POST', { name: 'Another project' })
      ).json(),
    );
    expect(other.archived).toBe(false);
    // Move the documents away, including the individually archived one, before deleting.
    runtime.store.updateDocument(
      active.id,
      runtime.store.row(active.id).revision,
      { projectId: other.id },
    );
    expect(
      (await call(`/api/projects/${starter.id}`, 'DELETE', { revision: 4 }))
        .status,
    ).toBe(409);
    runtime.store.unarchive(independentlyArchived.id);
    runtime.store.updateDocument(
      independentlyArchived.id,
      runtime.store.row(independentlyArchived.id).revision,
      { projectId: other.id },
    );
    expect(
      (await call(`/api/projects/${starter.id}`, 'DELETE', { revision: 4 }))
        .status,
    ).toBe(200);
    expect(runtime.store.createDocument().projectId).toBe(other.id);
    expect(
      (await call(`/api/projects/${starter.id}`, 'DELETE', { revision: 4 }))
        .status,
    ).toBe(404);
  } finally {
    await runtime.close();
    if (previous === undefined) delete process.env.UPSTREAM_TOKEN;
    else process.env.UPSTREAM_TOKEN = previous;
  }
});
