import { expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { slateNodesToInsertDelta } from '@slate-yjs/core';
import * as Y from 'yjs';
import { createDocumentTools } from '../src/server/ai-document';
import { createCollaboration } from '../src/server/documents';
import { openStore } from '../src/server/store';
import { documents } from '../src/server/db/schema';
import { bindDocument } from '../src/modules/documents/binding';
import {
  captureChatPassage,
  type ChatPassage,
} from '../src/modules/documents/chat-passage';
import {
  createDocumentEditor,
  fromMarkdown,
  toMarkdown,
} from '../src/modules/documents/schema';

const options = (toolCallId: string = crypto.randomUUID()) => ({
  toolCallId,
  messages: [],
  context: {},
});
const gistUrl = 'https://gist.github.com/octocat/6cad326836d38bd3a7ae';
const videoUrl = 'https://www.youtube.com/watch?v=M7lc1UVf-VE';

function fixture(markdown = 'Before. Selected words. After.') {
  const store = openStore(':memory:');
  const document = store.createDocument();
  const legacy = new Y.Doc();
  legacy
    .get('content', Y.XmlText)
    .applyDelta(slateNodesToInsertDelta(fromMarkdown(markdown)));
  store.db
    .update(documents)
    .set({ state: Buffer.from(Y.encodeStateAsUpdate(legacy)) })
    .where(eq(documents.id, document.id))
    .run();
  legacy.destroy();
  const sync = createCollaboration(store);
  const passages: ChatPassage[] = [];
  let generation = 1;
  let stopped = false;
  const tools = createDocumentTools({
    sync,
    documentId: document.id,
    runId: 'source-run',
    passages,
    generation: () => generation,
    assertCurrent: () => {
      if (stopped) throw new Error('Run stopped');
      if (store.getDocument(document.id).generation !== generation)
        throw new Error('Document changed');
    },
  });
  const read = async () => {
    const result = await tools.readDocument.execute!({}, options());
    if (!('blocks' in result)) throw new Error('Expected source blocks');
    return result;
  };
  return {
    store,
    sync,
    document,
    passages,
    tools,
    read,
    restored: () => {
      generation += 1;
    },
    stop: () => {
      stopped = true;
    },
    async attach() {
      const connection = await sync.openDocument(document.id, generation);
      const binding = bindDocument(connection.document!);
      try {
        const index = binding.editor.children.findIndex((node) =>
          JSON.stringify(node).includes('Selected words.'),
        );
        const text = binding.editor.api.string([index]);
        const start = text.indexOf('Selected words.');
        const passage = captureChatPassage(
          binding.editor,
          document.id,
          generation,
          {
            anchor: { path: [index, 0], offset: start },
            focus: {
              path: [index, 0],
              offset: start + 'Selected words.'.length,
            },
          },
        );
        passages.push(passage);
        return passage;
      } finally {
        binding.disconnect();
        await connection.disconnect();
      }
    },
    async close() {
      await sync.close();
      store.close();
    },
  };
}

test('agent source tools repair legacy block IDs and directly correct spelling without copied hashes', async () => {
  const current = fixture(
    'While I can see why, its no different: this usecase is bascially mechnical.',
  );
  try {
    const source = await current.read();
    expect(source.sourceFormat).toBe('markdown');
    const block = source.blocks[0]!;
    expect(typeof block.id).toBe('string');
    expect(block.markdown).toContain('bascially');
    expect(block).not.toHaveProperty('children');
    const input = {
      mode: 'replace' as const,
      blockId: String(block.id),
      markdown: block.markdown
        .replace('its no different', 'it’s no different')
        .replace('usecase', 'use case')
        .replace('bascially', 'basically')
        .replace('mechnical', 'mechanical'),
    };
    const call = options('spelling');
    expect(
      await current.tools.editDocument.execute!(input, call),
    ).toMatchObject({ status: 'applied' });
    expect(
      await current.tools.editDocument.execute!(input, call),
    ).toMatchObject({ status: 'applied', duplicate: true });
    const updated = await current.read();
    expect(updated.markdown).toContain(
      'it’s no different: this use case is basically mechanical.',
    );
    expect(updated.blocks).toHaveLength(1);
  } finally {
    await current.close();
  }
});

test('agent Markdown creates actual links, images, tables, code, and supported embeds and round trips', async () => {
  const current = fixture('Keep this paragraph.');
  const markdown = `## Resources\n\nRead [the guide](https://example.com/guide) and **important** details.\n\n![A diagram](/api/assets/diagram.png)\n\n[Watch](${videoUrl} "schreibtisch:embed")\n\n[Code](${gistUrl} "schreibtisch:embed")\n\n[Ordinary video link](${videoUrl})\n\n- First\n- Second\n\n| Name | Value |\n| --- | --- |\n| One | Two |\n\n\`\`\`ts\nconst answer = 42;\n\`\`\``;
  try {
    expect(
      await current.tools.editDocument.execute!(
        { mode: 'append', markdown },
        options(),
      ),
    ).toMatchObject({ status: 'applied' });
    const source = await current.read();
    const live = await current.sync.read(current.document.id, 1);
    expect(live.blocks.map((block) => block.type)).toEqual(
      expect.arrayContaining([
        'h2',
        'img',
        'media_embed',
        'table',
        'code_block',
      ]),
    );
    expect(
      live.blocks
        .filter((block) => block.type === 'media_embed')
        .map((block) => block.url),
    ).toEqual([videoUrl, gistUrl]);
    expect(JSON.stringify(live.blocks)).toContain('"type":"a"');
    expect(source.markdown).toContain('Keep this paragraph.');
    expect(source.markdown).toContain('[the guide](https://example.com/guide)');
    expect(source.markdown).toContain('"schreibtisch:embed"');
    expect(
      toMarkdown(createDocumentEditor(fromMarkdown(source.markdown))),
    ).toBe(source.markdown);
    expect(
      source.blocks.find((block) => block.markdown.includes('[the guide]'))
        ?.markdown,
    ).toContain('**important**');
    const version = current.store.listVersions(current.document.id)[0]!;
    await current.sync.restore(current.document.id, version.id, 1);
    expect((await current.sync.read(current.document.id, 2)).markdown).toBe(
      source.markdown,
    );
  } finally {
    await current.close();
  }
});

test('real concurrent edits conflict safely and refreshed source allows direct retry', async () => {
  const current = fixture(
    'A bascially mechnical example.\n\nKeep this link: [guide](https://example.com).',
  );
  try {
    const first = await current.read();
    const target = first.blocks[0]!;
    const connection = await current.sync.openDocument(current.document.id, 1);
    const binding = bindDocument(connection.document!);
    binding.editor.tf.insertText('New introduction. ', {
      at: { path: [0, 0], offset: 0 },
    });
    binding.flush();
    binding.disconnect();
    await connection.disconnect();
    const stale = await current.tools.editDocument.execute!(
      {
        mode: 'replace',
        blockId: String(target.id),
        markdown: 'A basically mechanical example.',
      },
      options(),
    );
    expect(stale).toMatchObject({
      status: 'conflict',
      retryable: true,
      sourceFormat: 'markdown',
    });
    if (!('blocks' in stale) || !stale.blocks)
      throw new Error('Expected current source');
    expect(stale.blocks[0]!.markdown).toContain('New introduction.');
    expect(stale.blocks[0]).not.toHaveProperty('children');
    const fresh = await current.read();
    const block = fresh.blocks[0]!;
    expect(
      await current.tools.editDocument.execute!(
        {
          mode: 'replace',
          blockId: String(block.id),
          markdown: block.markdown
            .replace('bascially', 'basically')
            .replace('mechnical', 'mechanical'),
        },
        options(),
      ),
    ).toMatchObject({ status: 'applied' });
    const updated = await current.read();
    expect(updated.markdown).toContain(
      'New introduction. A basically mechanical example.',
    );
    expect(updated.blocks[1]).toEqual(first.blocks[1]);
  } finally {
    await current.close();
  }
});

test('attached passages read Markdown and insert inline rich content without altering surrounding text', async () => {
  const current = fixture();
  try {
    const passage = await current.attach();
    await expect(
      current.tools.editPassage.execute!(
        { passageId: passage.id, markdown: 'No read' },
        options(),
      ),
    ).rejects.toThrow('Read');
    const selected = await current.tools.readPassage.execute!(
      { passageId: passage.id },
      options(),
    );
    expect(selected).toMatchObject({
      sourceFormat: 'markdown',
      markdown: 'Selected words.\n',
    });
    const input = {
      passageId: passage.id,
      markdown: '**Clearer** [words](https://example.com).',
    };
    const call = options('inline-source');
    expect(await current.tools.editPassage.execute!(input, call)).toMatchObject(
      { status: 'applied' },
    );
    expect(await current.tools.editPassage.execute!(input, call)).toMatchObject(
      { duplicate: true },
    );
    const source = await current.read();
    expect(source.markdown).toContain(
      'Before. **Clearer** [words](https://example.com). After.',
    );
    const live = await current.sync.read(current.document.id, 1);
    expect(JSON.stringify(live.blocks)).toContain('"type":"a"');
  } finally {
    await current.close();
  }
});

test('passage replacement can insert embeds and images while preserving unselected text', async () => {
  const current = fixture();
  try {
    const passage = await current.attach();
    await current.tools.readPassage.execute!(
      { passageId: passage.id },
      options(),
    );
    expect(
      await current.tools.editPassage.execute!(
        {
          passageId: passage.id,
          markdown: `[Watch](${videoUrl} "schreibtisch:embed")\n\n![Diagram](/api/assets/diagram.png)\n\n[Code](${gistUrl} "schreibtisch:embed")`,
        },
        options(),
      ),
    ).toMatchObject({ status: 'applied' });
    const live = await current.sync.read(current.document.id, 1);
    expect(
      live.blocks
        .filter((block) => block.type === 'media_embed')
        .map((block) => block.url),
    ).toEqual([videoUrl, gistUrl]);
    expect(live.blocks.some((block) => block.type === 'img')).toBe(true);
    expect(live.markdown).toContain('Before.');
    expect(live.markdown).toContain('After.');
    expect(new Set(live.blocks.map((block) => block.id)).size).toBe(
      live.blocks.length,
    );
  } finally {
    await current.close();
  }
});

test('formatting changes and restored generations invalidate inspected source, and cancelled tools stop', async () => {
  const current = fixture();
  try {
    const passage = await current.attach();
    await current.tools.readPassage.execute!(
      { passageId: passage.id },
      options(),
    );
    const connection = await current.sync.openDocument(current.document.id, 1);
    const binding = bindDocument(connection.document!);
    binding.editor.tf.setNodes({ bold: true }, { at: [0, 0] });
    binding.flush();
    binding.disconnect();
    await connection.disconnect();
    await expect(
      current.tools.editPassage.execute!(
        { passageId: passage.id, markdown: 'Changed' },
        options(),
      ),
    ).rejects.toThrow('changed');
    const source = await current.read();
    const version = current.store.listVersions(current.document.id)[0]!;
    await current.sync.restore(current.document.id, version.id, 1);
    current.restored();
    await expect(
      current.tools.editDocument.execute!(
        {
          mode: 'replace',
          blockId: String(source.blocks[0]!.id),
          markdown: 'Old source',
        },
        options(),
      ),
    ).rejects.toThrow('Read');
    await expect(
      current.tools.readPassage.execute!({ passageId: passage.id }, options()),
    ).rejects.toThrow('not available');
    current.stop();
    await expect(current.read()).rejects.toThrow('Run stopped');
  } finally {
    await current.close();
  }
});
