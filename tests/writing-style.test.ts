import { expect, test } from 'bun:test';
import { createRuntime } from '../src/server/api';
import {
  readWritingStyle,
  saveWritingStyle,
  resolvedWritingStyle,
} from '../src/server/writing-style';

test('writing styles inherit in order, summaries stay compact, and stale saves cannot erase a learned style', async () => {
  const runtime = createRuntime(':memory:');
  try {
    const document = runtime.store.createDocument('Voice');
    const global = { scope: 'global' } satisfies Parameters<
      typeof readWritingStyle
    >[1];
    const project = { scope: 'project', id: 'default' } satisfies Parameters<
      typeof readWritingStyle
    >[1];
    const local = { scope: 'document', id: document.id } satisfies Parameters<
      typeof readWritingStyle
    >[1];
    expect(readWritingStyle(runtime.store, project)).toEqual({
      specification: '',
      summary: '',
      revision: 1,
    });
    saveWritingStyle(runtime.store, global, 1, {
      specification: 'Global detailed voice',
      summary: 'Global short',
    });
    saveWritingStyle(runtime.store, project, 1, {
      specification: 'Project detailed voice',
      summary: 'Project short',
    });
    saveWritingStyle(runtime.store, local, 1, {
      specification: 'Document detailed voice',
      summary: 'Document short',
    });
    const full = resolvedWritingStyle(runtime.store, document.id);
    expect(full).toContain('Global detailed voice');
    expect(full.indexOf('Global detailed voice')).toBeLessThan(
      full.indexOf('Project detailed voice'),
    );
    expect(full.indexOf('Project detailed voice')).toBeLessThan(
      full.indexOf('Document detailed voice'),
    );
    expect(full).toContain('Document preferences override project preferences');
    const compact = resolvedWritingStyle(runtime.store, document.id, true);
    expect(compact).toContain('Global short');
    expect(compact).toContain('Project short');
    expect(compact).toContain('Document short');
    expect(compact).not.toContain('detailed');
    expect(() =>
      saveWritingStyle(runtime.store, project, 1, {
        specification: 'Stale',
        summary: 'Stale',
      }),
    ).toThrow('changed elsewhere');
    expect(readWritingStyle(runtime.store, project).specification).toBe(
      'Project detailed voice',
    );
    saveWritingStyle(runtime.store, local, 2, {
      specification: '',
      summary: '',
    });
    expect(resolvedWritingStyle(runtime.store, document.id)).not.toContain(
      'Document detailed voice',
    );
    expect(resolvedWritingStyle(runtime.store, document.id)).toContain(
      'Project detailed voice',
    );
    runtime.store.archive(document.id);
    runtime.store.deleteDocument(document.id);
    expect(
      runtime.store.sqlite
        .query('select * from settings where key = ?')
        .all(`writing-style:document:${document.id}`),
    ).toHaveLength(0);
  } finally {
    await runtime.close();
  }
});
