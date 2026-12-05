import { NodeApi, TextApi, type Value, type Descendant } from 'platejs';

export type DocumentLink = { path: number[]; url: string; text: string };
export type DocumentImage = { path: number[]; url: string; alt: string };
export type DocumentResources = {
  links: DocumentLink[];
  images: DocumentImage[];
};
export type DocumentResourceIndex = DocumentResources & {
  documentId: string;
  generation: number;
};

export function documentResources(value: Value): DocumentResources {
  const links: DocumentLink[] = [];
  const images: DocumentImage[] = [];
  const visit = (node: Descendant, path: number[]) => {
    if (TextApi.isText(node)) return;
    if (node.type === 'a')
      links.push({
        path,
        url: String(node.url ?? ''),
        text: NodeApi.string(node),
      });
    if (node.type === 'img') {
      const caption = Array.isArray(node.caption)
        ? node.caption
            .map((part) =>
              typeof part === 'object' &&
              part !== null &&
              'text' in part &&
              typeof part.text === 'string'
                ? part.text
                : '',
            )
            .join('')
        : '';
      images.push({
        path,
        url: String(node.url ?? ''),
        alt: typeof node.alt === 'string' ? node.alt : caption,
      });
      return;
    }
    node.children.forEach((child, index) => visit(child, [...path, index]));
  };
  value.forEach((node, index) => visit(node, [index]));
  return { links, images };
}
