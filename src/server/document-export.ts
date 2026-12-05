import { and, eq } from 'drizzle-orm';
import { strToU8, zipSync } from 'fflate';
import { TextApi, type Value, type Descendant } from 'platejs';
import { createDocumentEditor, toMarkdown } from '../modules/documents/schema';
import { assets } from './db/schema';
import { imageMime } from './image-import';
import { fetchPublic } from './network';
import { AppError, type Store } from './store';

const extensions: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
};

export async function exportDocument({
  store,
  documentId,
  title,
  body,
  origin,
}: {
  store: Store;
  documentId: string;
  title: string;
  body: Value;
  origin: string;
}) {
  const value = structuredClone(body);
  const images: { node: Descendant; source: string }[] = [];
  const visit = (node: Descendant) => {
    if (TextApi.isText(node)) return;
    if (node.type === 'img' && typeof node.url === 'string')
      images.push({ node, source: node.url });
    for (const child of node.children) visit(child);
  };
  value.forEach(visit);
  const files: Record<string, Uint8Array> = {};
  const paths = new Map<string, string>();
  let size = 0;
  if (new Set(images.map((image) => image.source)).size > 100)
    throw new AppError(413, 'Export supports up to 100 images.');
  for (const { node, source } of images) {
    let path = paths.get(source);
    if (!path) {
      let bytes: Uint8Array;
      try {
        const url = new URL(source, origin);
        const local =
          url.origin === origin &&
          url.pathname.match(/^\/api\/assets\/([^/]+)$/);
        if (local) {
          const asset = store.db
            .select()
            .from(assets)
            .where(
              and(eq(assets.id, local[1]!), eq(assets.documentId, documentId)),
            )
            .get();
          if (!asset) throw new Error('Image is missing from this document');
          bytes = new Uint8Array(await Bun.file(asset.path).arrayBuffer());
        } else if (url.protocol === 'data:') {
          const match = source.match(
            /^data:image\/(?:png|jpe?g|gif|webp);base64,([A-Za-z0-9+/=\s]+)$/i,
          );
          if (!match) throw new Error('Unsupported embedded image');
          bytes = Buffer.from(match[1]!, 'base64');
        } else {
          bytes = (await fetchPublic(url.href)).bytes;
        }
        const mime = imageMime(bytes);
        size += bytes.length;
        if (size > 50_000_000)
          throw new AppError(413, 'Export images exceed the 50 MB limit.');
        path = `images/image-${paths.size + 1}.${extensions[mime]}`;
        files[path] = bytes;
        paths.set(source, path);
      } catch (error) {
        if (error instanceof AppError && error.status === 413) throw error;
        throw new AppError(
          422,
          `Could not include image ${paths.size + 1} in export. ${error instanceof Error ? error.message : 'Image unavailable'}`,
        );
      }
    }
    if (!TextApi.isText(node)) node.url = path;
  }
  const markdown = toMarkdown(createDocumentEditor(value));
  const stem =
    title
      .replace(/[^\p{L}\p{N} _-]/gu, '')
      .trim()
      .slice(0, 100) || 'document';
  const extension = images.length ? 'zip' : 'md';
  const filename = `${stem}.${extension}`;
  const headers = {
    'Content-Type': images.length
      ? 'application/zip'
      : 'text/markdown; charset=utf-8',
    'Content-Disposition': `attachment; filename="document.${extension}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
  };
  if (!images.length) return new Response(markdown, { headers });
  files[`${stem}.md`] = strToU8(markdown);
  return new Response(Buffer.from(zipSync(files, { level: 0 })), { headers });
}
