import { parseImageHTML } from './clipboard';
import { createSlateEditor, type Value, type SlateEditor } from 'platejs';
import {
  BaseBasicBlocksPlugin,
  BaseBasicMarksPlugin,
} from '@platejs/basic-nodes';
import { BaseLinkPlugin } from '@platejs/link';
import { BaseCodeBlockPlugin } from '@platejs/code-block';
import { codeBlockOptions } from './code-blocks';
import { BaseImagePlugin, BaseMediaEmbedPlugin } from '@platejs/media';
import { embedMarkdownRules, mediaEmbedConfiguration } from './embeds';
import { BaseListPlugin } from '@platejs/list';
import { BaseTablePlugin } from '@platejs/table';
import { MarkdownPlugin, serializeMd, deserializeMd } from '@platejs/markdown';
import remarkGfm from 'remark-gfm';
import { z } from 'zod';

export const documentMarkdownPlugin = MarkdownPlugin.configure({
  options: { remarkPlugins: [remarkGfm], rules: embedMarkdownRules },
});

export const documentPlugins = [
  BaseBasicBlocksPlugin,
  BaseBasicMarksPlugin,
  BaseLinkPlugin,
  BaseListPlugin,
  BaseTablePlugin,
  BaseCodeBlockPlugin.configure({ options: codeBlockOptions }),
  BaseImagePlugin.configure({
    parsers: { html: { deserializer: { parse: parseImageHTML } } },
  }),
  BaseMediaEmbedPlugin.configure(mediaEmbedConfiguration),
  documentMarkdownPlugin,
];
export const createDocumentEditor = (value?: Value) =>
  createSlateEditor({ plugins: documentPlugins, ...(value ? { value } : {}) });
export const toMarkdown = (editor: SlateEditor) => serializeMd(editor);
export const fromMarkdown = (text: string): Value => {
  const editor = createDocumentEditor();
  const value = deserializeMd(editor, text);
  return value.length ? value : [{ type: 'p', children: [{ text: '' }] }];
};
export const emptyDocument = (): Value => [
  { type: 'p', id: crypto.randomUUID(), children: [{ text: '' }] },
];
export const withBlockIds = (value: Value): Value => {
  const used = new Set<string>();
  return value.map((node) => {
    const id =
      typeof node.id === 'string' && node.id.length > 0 && !used.has(node.id)
        ? node.id
        : crypto.randomUUID();
    used.add(id);
    return { ...node, id };
  });
};
export const fingerprint = (value: unknown) =>
  new Bun.CryptoHasher('sha256')
    .update(
      JSON.stringify(value, (_key, entry: unknown) =>
        entry !== null && typeof entry === 'object' && !Array.isArray(entry)
          ? Object.fromEntries(
              Object.keys(entry)
                .sort()
                .map((key) => [key, Reflect.get(entry, key)]),
            )
          : entry,
      ),
    )
    .digest('hex');
export const referenceSchema = z.object({
  url: z.url().refine((u) => /^https?:/.test(u), 'Use an HTTP or HTTPS URL'),
  title: z.string().max(500).default(''),
  notes: z.string().max(30000).default(''),
  description: z.string().max(2000).default(''),
  icon: z.string().max(4000).default(''),
  excerpt: z.string().max(30000).default(''),
});

export interface TextLeaf {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
  [key: string]: unknown;
}
export interface DocumentNode {
  type: string;
  id?: string;
  children: (TextLeaf | DocumentNode)[];
  [key: string]: unknown;
}
const textNode = z.object({ text: z.string() }).passthrough();
const blockNode: z.ZodType<DocumentNode> = z.lazy(() =>
  z
    .object({
      type: z.string(),
      id: z.string().optional(),
      children: z.array(z.union([textNode, blockNode])),
    })
    .passthrough(),
);
export const bodySchema = z.array(blockNode);
export const parseBody = (value: unknown): Value => bodySchema.parse(value);
