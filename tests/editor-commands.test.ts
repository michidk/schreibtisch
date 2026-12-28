import { expect, test } from 'bun:test';
import {
  createDocumentEditor,
  toMarkdown,
} from '../src/modules/documents/schema';
import { slashQuery, typedSlash } from '../src/routes/-components/slash-menu';
import { matchCommands } from '../src/components/command-palette';
import {
  formatSelection,
  historyShortcut,
  formattingCommands,
  insertDocumentTable,
  insertMarkdown,
  slashOpensCommands,
} from '../src/modules/documents/editor-commands';

test('document undo shortcuts support Ctrl/Cmd+Z and redo without intercepting composition or ordinary typing', () => {
  const event = {
    key: 'z',
    ctrlKey: true,
    metaKey: false,
    altKey: false,
    shiftKey: false,
  };
  expect(historyShortcut(event)).toBe('undo');
  expect(historyShortcut({ ...event, ctrlKey: false, metaKey: true })).toBe(
    'undo',
  );
  expect(historyShortcut({ ...event, key: 'Z', shiftKey: true })).toBe('redo');
  expect(
    historyShortcut({
      ...event,
      ctrlKey: false,
      metaKey: true,
      shiftKey: true,
    }),
  ).toBe('redo');
  expect(historyShortcut({ ...event, key: 'y' })).toBe('redo');
  expect(
    historyShortcut({ ...event, key: 'y', ctrlKey: false, metaKey: true }),
  ).toBeUndefined();
  expect(historyShortcut({ ...event, isComposing: true })).toBeUndefined();
  expect(historyShortcut({ ...event, ctrlKey: false })).toBeUndefined();
  expect(historyShortcut({ ...event, altKey: true })).toBeUndefined();
});

test('palette formatting uses the saved selection after typing before it', () => {
  const editor = createDocumentEditor([
    { type: 'p', children: [{ text: 'Keep these words intact.' }] },
  ]);
  editor.tf.select({
    anchor: { path: [0, 0], offset: 5 },
    focus: { path: [0, 0], offset: 16 },
  });
  const saved = editor.api.rangeRef(editor.selection!);
  editor.tf.insertText('New: ', { at: { path: [0, 0], offset: 0 } });
  editor.tf.select(saved.unref()!);
  formatSelection(editor, 'bold');
  expect(toMarkdown(editor)).toContain('New: Keep **these words** intact.');
});
test('palette block and list commands toggle using Plate transforms and preserve content', () => {
  const editor = createDocumentEditor([
    { type: 'p', children: [{ text: 'An idea' }] },
  ]);
  editor.tf.select({ path: [0, 0], offset: 2 });
  formatSelection(editor, 'h2');
  expect(toMarkdown(editor)).toContain('## An idea');
  formatSelection(editor, 'p');
  expect(editor.children[0]!.type).toBe('p');
  formatSelection(editor, 'bullets');
  expect(editor.children[0]!.listStyleType).toBe('disc');
  formatSelection(editor, 'bullets');
  expect(editor.children[0]!.listStyleType).toBeUndefined();
  formatSelection(editor, 'code-block');
  expect(editor.children[0]!.type).toBe('code_block');
  formatSelection(editor, 'p');
  expect(editor.children[0]!.type).toBe('p');
  expect(editor.api.string([0])).toBe('An idea');
});

test('a slash opens commands at word starts and on selections, but not mid-word or in code', () => {
  const editor = createDocumentEditor([
    { type: 'p', children: [{ text: 'and or' }] },
    { type: 'p', children: [{ text: '' }] },
  ]);
  editor.tf.select({ path: [1, 0], offset: 0 });
  expect(slashOpensCommands(editor)).toBe(true);
  editor.tf.select({ path: [0, 0], offset: 4 });
  expect(slashOpensCommands(editor)).toBe(true);
  editor.tf.select({ path: [0, 0], offset: 3 });
  expect(slashOpensCommands(editor)).toBe(false);
  editor.tf.select({
    anchor: { path: [0, 0], offset: 1 },
    focus: { path: [0, 0], offset: 3 },
  });
  expect(slashOpensCommands(editor)).toBe(true);
  expect(slashOpensCommands(editor, true)).toBe(false);
  formatSelection(editor, 'code-block');
  expect(slashOpensCommands(editor)).toBe(false);
});
test('the inline menu follows the text typed after the slash and filters commands', () => {
  const editor = createDocumentEditor([
    { type: 'p', children: [{ text: 'Go ' }] },
  ]);
  editor.tf.select({ path: [0, 0], offset: 3 });
  editor.tf.insertText('/');
  expect(slashOpensCommands(editor, true)).toBe(true);
  const start = editor.api.pointRef(
    { path: [0, 0], offset: 3 },
    { affinity: 'backward' },
  );
  expect(slashQuery(editor, start.current)).toBe('');
  editor.tf.insertText('head 2');
  expect(slashQuery(editor, start.current)).toBe('head 2');
  const commands = formattingCommands.map((command) => ({
    ...command,
    group: 'Formatting',
    run: () => {},
  }));
  expect(
    matchCommands(commands, 'heading 2').map((command) => command.id)[0],
  ).toBe('h2');
  expect(matchCommands(commands, 'zzz')).toEqual([]);
  expect(matchCommands(commands, '')).toEqual(commands);
  editor.tf.select({ path: [0, 0], offset: 1 });
  expect(slashQuery(editor, start.current)).toBeNull();
  start.unref();
});

test('a typed slash opens commands, also right after toggling a mark', async () => {
  const editor = createDocumentEditor([
    { type: 'p', children: [{ text: '' }] },
  ]);
  editor.tf.select({ path: [0, 0], offset: 0 });
  editor.tf.insertText('/');
  expect(typedSlash(editor)).toEqual({ path: [0, 0], offset: 0 });
  await Promise.resolve();
  expect(typedSlash(editor)).toBeNull();
  editor.tf.insertText(' ');
  editor.tf.addMark('bold', true);
  editor.tf.insertText('/');
  const start = typedSlash(editor)!;
  expect(
    editor.api.string({ anchor: start, focus: editor.selection!.focus }),
  ).toBe('/');
  await Promise.resolve();
  editor.tf.insertText('and/');
  expect(typedSlash(editor)).toBeNull();
});

test('AI-written Markdown joins a paragraph mid-text and keeps block formatting on an empty line', () => {
  const editor = createDocumentEditor([
    { type: 'p', children: [{ text: 'Intro. Outro.' }] },
    { type: 'p', children: [{ text: '' }] },
  ]);
  editor.tf.select({ path: [0, 0], offset: 7 });
  insertMarkdown(editor, 'One **bold** line.');
  expect(toMarkdown(editor)).toContain('Intro. One **bold** line.Outro.');
  editor.tf.select(editor.api.end([])!);
  insertMarkdown(editor, '## Heading\n\nBody');
  expect(toMarkdown(editor)).toContain('line.Outro.\n\n## Heading\n\nBody');
});

test('the table command inserts an editable table with a header row', () => {
  const editor = createDocumentEditor([
    { type: 'p', children: [{ text: 'Before' }] },
  ]);
  editor.tf.select({ path: [0, 0], offset: 6 });
  insertDocumentTable(editor);
  const table = editor.children.find((node) => node.type === 'table')!;
  expect(table.children).toHaveLength(3);
  expect(JSON.stringify(table.children[0])).toContain('"type":"th"');
  expect(editor.api.string([0])).toBe('Before');
  editor.tf.insertText('Name');
  expect(toMarkdown(editor)).toContain('| Name |');
});
