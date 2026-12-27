import type { ReactNode } from 'react';
import { ActionTooltip } from './action-tooltip';
import { parseEmbedUrl } from '../modules/documents/embeds';

export function DocumentEmbed({
  url,
  actions,
}: {
  url: string;
  actions?: ReactNode;
}) {
  const source = parseEmbedUrl(url);
  if (!source)
    return (
      <div className="document-embed-unavailable">
        Unsupported embed.{actions}
      </div>
    );
  return (
    <figure className={`document-embed document-embed-${source.provider}`}>
      {source.provider === 'youtube' ? (
        <iframe
          className="document-embed-frame"
          title="YouTube video"
          src={source.frameUrl}
          loading="lazy"
          referrerPolicy="strict-origin-when-cross-origin"
          sandbox="allow-scripts allow-same-origin allow-presentation"
          allow="encrypted-media; fullscreen; picture-in-picture"
          allowFullScreen
        />
      ) : (
        <iframe
          className="document-embed-frame"
          title="GitHub Gist"
          srcDoc={`<!doctype html><html><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src https://gist.github.com; style-src 'unsafe-inline' https://github.githubassets.com; img-src https://github.githubassets.com https://avatars.githubusercontent.com;"><style>body{margin:0;padding:8px;font:14px system-ui;overflow-wrap:anywhere}.gist{max-width:100%}.gist .gist-data{max-width:100%;overflow:auto}</style></head><body><script src="${source.scriptUrl}"></script></body></html>`}
          loading="lazy"
          referrerPolicy="no-referrer"
          sandbox="allow-scripts"
        />
      )}
      <figcaption className="document-embed-caption">
        <ActionTooltip
          label={`Open ${source.label}`}
          description="Open the original content in a new tab if the embed is unavailable."
        >
          <a
            href={source.url}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
          >
            Open {source.label}
          </a>
        </ActionTooltip>
        {actions}
      </figcaption>
    </figure>
  );
}
