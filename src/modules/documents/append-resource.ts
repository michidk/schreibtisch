import type { SlateEditor, Value } from 'platejs';
import { imageValueSchema, type ImageValue } from '../metadata/schema';
import { linkUrl } from './links';

export type NewDocumentResource =
  | { kind: 'link'; url: string; text: string }
  | { kind: 'image'; image: ImageValue };

export function appendResource(
  editor: SlateEditor,
  resource: NewDocumentResource,
) {
  const nodes: Value = [];
  if (resource.kind === 'link') {
    const url = linkUrl(resource.url);
    nodes.push({
      type: 'p',
      id: crypto.randomUUID(),
      children: [
        { text: '' },
        { type: 'a', url, children: [{ text: resource.text.trim() || url }] },
        { text: '' },
      ],
    });
  } else {
    const image = imageValueSchema.parse(resource.image);
    nodes.push({
      type: 'img',
      id: crypto.randomUUID(),
      ...image,
      caption: [{ text: image.alt }],
      children: [{ text: '' }],
    });
    nodes.push({
      type: 'p',
      id: crypto.randomUUID(),
      children: [{ text: '' }],
    });
  }
  editor.tf.insertNodes(nodes, { at: [editor.children.length] });
}
