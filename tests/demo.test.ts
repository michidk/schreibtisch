import { describe, expect, test } from 'bun:test';
import { newDocument, sampleDocuments } from '../demo/model';
import {
  createDocumentEditor,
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
