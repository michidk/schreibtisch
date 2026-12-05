import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { fetchPublic } from './network';
import { AppError, type Store } from './store';
import { eq } from 'drizzle-orm';
import { assets } from './db/schema';

export const imageImportSchema = z.object({
  source: z.string().max(1_900_000),
  name: z.string().max(500).default('Pasted image'),
});

export function imageMime(bytes: Uint8Array) {
  const head = Buffer.from(bytes.subarray(0, 16));
  if (
    head.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return 'image/png';
  if (head[0] === 255 && head[1] === 216 && head[2] === 255)
    return 'image/jpeg';
  if (/^GIF8[79]a/.test(head.toString('ascii'))) return 'image/gif';
  if (
    head.toString('ascii', 0, 4) === 'RIFF' &&
    head.toString('ascii', 8, 12) === 'WEBP'
  )
    return 'image/webp';
  throw new AppError(400, 'Use a PNG, JPEG, GIF, or WebP image');
}

export async function importImage(
  store: Store,
  dataDir: string,
  documentId: string,
  input: z.infer<typeof imageImportSchema>,
) {
  store.row(documentId);
  const data = input.source.match(
    /^data:image\/(?:png|jpe?g|gif|webp);base64,([A-Za-z0-9+/=\s]+)$/i,
  );
  const bytes = data
    ? Buffer.from(data[1]!, 'base64')
    : (await fetchPublic(input.source)).bytes;
  if (bytes.length > 2_000_000)
    throw new AppError(413, 'Image exceeds the 2 MB limit');
  return saveImage(store, dataDir, documentId, bytes, input.name);
}

export async function saveImage(
  store: Store,
  dataDir: string,
  documentId: string,
  bytes: Uint8Array,
  name: string,
) {
  const document = store.row(documentId);
  if (document.archived) throw new AppError(409, 'Document is archived');
  if (bytes.length > 20_000_000)
    throw new AppError(413, 'Image exceeds the 20 MB limit');
  const mime = imageMime(bytes);
  const id = crypto.randomUUID();
  const path = join(dataDir, 'assets', id);
  await mkdir(join(dataDir, 'assets'), { recursive: true });
  await writeFile(path, bytes);
  store.db
    .insert(assets)
    .values({
      id,
      documentId,
      path,
      mime,
      name,
      createdAt: Date.now(),
    })
    .run();
  store.emit('assets', documentId);
  return { id, url: `/api/assets/${id}` };
}

export async function prepareImage(
  store: Store,
  dataDir: string,
  documentId: string,
  source: string,
) {
  const match = source.match(/^\/api\/assets\/([a-f0-9-]+)$/);
  if (match) {
    const asset = store.db
      .select()
      .from(assets)
      .where(eq(assets.id, match[1]!))
      .get();
    if (!asset || asset.documentId !== documentId)
      throw new AppError(404, 'Image not found in this document');
    return { id: asset.id, url: source };
  }
  return importImage(store, dataDir, documentId, {
    source,
    name: 'Image edit source',
  });
}
export async function readImage(
  store: Store,
  dataDir: string,
  documentId: string,
  source: string,
) {
  const prepared = await prepareImage(store, dataDir, documentId, source);
  const asset = store.db
    .select()
    .from(assets)
    .where(eq(assets.id, prepared.id))
    .get();
  if (!asset) throw new AppError(404, 'Image not found');
  const bytes = new Uint8Array(await Bun.file(asset.path).arrayBuffer());
  if (bytes.length > 20_000_000)
    throw new AppError(413, 'Image exceeds the 20 MB limit');
  return { ...prepared, bytes, mime: imageMime(bytes) };
}
