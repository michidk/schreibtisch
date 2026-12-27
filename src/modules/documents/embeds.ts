import { insertMediaEmbed, parseVideoUrl } from '@platejs/media';
import {
  defaultRules,
  type MdParagraph,
  type MdRules,
} from '@platejs/markdown';
import type { SlateEditor } from 'platejs';

export const embedMarkdownTitle = 'schreibtisch:embed';

export type DocumentEmbedSource =
  | {
      provider: 'youtube';
      url: string;
      frameUrl: string;
      label: string;
    }
  | {
      provider: 'gist';
      url: string;
      scriptUrl: string;
      label: string;
    };

const youtubeHosts = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

function videoStart(value: string | null) {
  if (!value) return 0;
  if (/^\d+s?$/.test(value))
    return Math.min(Number.parseInt(value, 10), 2147483647);
  const duration = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(value);
  return duration
    ? Math.min(
        Number(duration[1] ?? 0) * 3600 +
          Number(duration[2] ?? 0) * 60 +
          Number(duration[3] ?? 0),
        2147483647,
      )
    : 0;
}

export function parseEmbedUrl(value: string): DocumentEmbedSource | null {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port)
    return null;
  if (youtubeHosts.has(url.hostname)) {
    const videoUrl = new URL(url);
    if (videoUrl.hostname.endsWith('youtube-nocookie.com'))
      videoUrl.hostname = 'www.youtube.com';
    const video = parseVideoUrl(videoUrl.href);
    if (video?.provider !== 'youtube' || !video.id) return null;
    const start = videoStart(
      url.searchParams.get('start') ?? url.searchParams.get('t'),
    );
    return {
      provider: 'youtube',
      url: `https://www.youtube.com/watch?v=${video.id}${start ? `&t=${start}s` : ''}`,
      frameUrl: `https://www.youtube-nocookie.com/embed/${video.id}${start ? `?start=${start}` : ''}`,
      label: 'YouTube video',
    };
  }
  if (url.hostname === 'gist.github.com') {
    const gist = /^\/([a-z\d](?:[a-z\d-]{0,38}))\/([a-f\d]{5,64})\/?$/i.exec(
      url.pathname,
    );
    if (!gist) return null;
    const source = `https://gist.github.com/${gist[1]}/${gist[2]}`;
    return {
      provider: 'gist',
      url: source,
      scriptUrl: `${source}.js`,
      label: 'GitHub Gist',
    };
  }
  return null;
}

export const mediaEmbedConfiguration = {
  options: {
    isUrl: (value: string) => !!parseEmbedUrl(value),
    transformUrl: (value: string) => parseEmbedUrl(value)?.url ?? '',
  },
  parsers: {
    html: {
      deserializer: {
        parse: ({ element, type }: { element: HTMLElement; type: string }) => {
          const source = parseEmbedUrl(element.getAttribute('src') ?? '');
          return source ? { type, url: source.url } : undefined;
        },
      },
    },
  },
};

export const embedMarkdownRules: MdRules = {
  media_embed: {
    serialize: (node) => {
      const source = parseEmbedUrl(String(node.url ?? ''));
      return {
        type: 'paragraph',
        children: source
          ? [
              {
                type: 'link',
                url: source.url,
                title: embedMarkdownTitle,
                children: [{ type: 'text', value: source.label }],
              },
            ]
          : [{ type: 'text', value: 'Unsupported embed' }],
      };
    },
  },
  p: {
    deserialize: (node: MdParagraph, decoration, options) => {
      const link = node.children.length === 1 ? node.children[0] : undefined;
      const source =
        link?.type === 'link' && link.title === embedMarkdownTitle
          ? parseEmbedUrl(link.url)
          : null;
      if (source)
        return {
          type: 'media_embed',
          url: source.url,
          children: [{ text: '' }],
        };
      return defaultRules.p!.deserialize!(node, decoration, options);
    },
  },
};

export function insertDocumentEmbed(editor: SlateEditor, value: string) {
  const source = parseEmbedUrl(value);
  if (!source)
    throw new Error('Enter a valid HTTPS YouTube video or GitHub Gist URL.');
  if (!editor.selection) editor.tf.select(editor.api.end([])!);
  const index = editor.selection!.anchor.path[0]! + 1;
  editor.tf.withNewBatch(() => {
    insertMediaEmbed(
      editor,
      { url: source.url },
      { at: [index], nextBlock: false, select: true },
    );
    editor.tf.setNodes(
      { url: source.url, id: crypto.randomUUID() },
      { at: [index] },
    );
    const next = editor.children[index + 1];
    if (!next || next.type === 'media_embed')
      editor.tf.insertNodes(
        { type: 'p', children: [{ text: '' }] },
        { at: [index + 1], select: true },
      );
    else editor.tf.select(editor.api.start([index + 1])!);
  });
}
