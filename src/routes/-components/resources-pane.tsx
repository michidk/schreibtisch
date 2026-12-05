import { useState } from 'react';
import { Button } from '../../components/ui/button';
import { ActionTooltip } from '../../components/action-tooltip';
import { ArrowUpRight, ImageOff, Plus, ExternalLink } from 'lucide-react';
import { ScrollArea } from '../../components/ui/scroll-area';
import { IconButton } from '../../components/icon-button';
import type { DocumentResources } from '../../modules/documents/resources';

export function ResourcesPane({
  kind,
  resources,
  onReveal,
  onAdd,
}: {
  kind: 'Links' | 'Images';
  onAdd: () => void;
  resources: DocumentResources | null;
  onReveal: (path: number[], image: boolean) => void;
}) {
  const [missingOnly, setMissingOnly] = useState(false);
  if (!resources)
    return (
      <div className="pane-empty" role="status">
        Loading document {kind.toLowerCase()}…
      </div>
    );
  const items = kind === 'Links' ? resources.links : resources.images;
  return (
    <ScrollArea className="pane-scroll">
      <div className="pane-heading">
        <h2>
          {kind} <span className="count">{items.length}</span>
        </h2>
        <IconButton
          aria-label={kind === 'Links' ? 'Add link' : 'Add image'}
          description="Add to the end of the document."
          onClick={onAdd}
        >
          <Plus />
        </IconButton>
      </div>
      {kind === 'Images' && resources.images.length > 0 && (
        <label className="resource-filter">
          <input
            type="checkbox"
            checked={missingOnly}
            onChange={(event) => setMissingOnly(event.target.checked)}
          />{' '}
          Missing ALT only{' '}
          <span className="count">
            {resources.images.filter((image) => !image.alt.trim()).length}
          </span>
        </label>
      )}
      {kind === 'Images' &&
        missingOnly &&
        resources.images.length > 0 &&
        resources.images.every((image) => image.alt.trim()) && (
          <p className="pane-hint">Every image has a description.</p>
        )}
      {!items.length && (
        <div className="pane-empty-state">
          <p>No {kind.toLowerCase()} in this document yet.</p>
          <Button size="sm" variant="secondary" onClick={onAdd}>
            <Plus /> {kind === 'Links' ? 'Add link' : 'Add image'}
          </Button>
        </div>
      )}
      <div className="document-resource-list">
        {kind === 'Links'
          ? resources.links.map((link) => (
              <div className="document-resource" key={link.path.join('.')}>
                <div className="resource-details">
                  <strong>{link.text || 'Untitled link'}</strong>
                  <span className="resource-url">
                    {link.url || 'Missing URL'}
                  </span>
                </div>
                {/^(https?:|mailto:)/i.test(link.url) && (
                  <ActionTooltip
                    label="Open link"
                    description="Open the destination in a new tab."
                  >
                    <a
                      className="resource-external-link"
                      href={link.url}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`Open ${link.text || link.url}`}
                    >
                      <ExternalLink size={14} />
                    </a>
                  </ActionTooltip>
                )}
                <IconButton
                  aria-label={`Find link: ${link.text || link.url}`}
                  description="Select this link in the document."
                  onClick={() => onReveal(link.path, false)}
                >
                  <ArrowUpRight />
                </IconButton>
              </div>
            ))
          : resources.images.map((image, index) =>
              missingOnly && image.alt.trim() ? null : (
                <div
                  className="document-resource image-resource"
                  key={image.path.join('.')}
                >
                  <div className="resource-image-preview">
                    <ResourceThumbnail
                      key={image.url}
                      url={image.url}
                      alt={image.alt}
                    />
                  </div>
                  <div className="resource-image-heading">
                    <strong>Image {index + 1}</strong>
                    <IconButton
                      aria-label={`Edit description for image ${index + 1}`}
                      description="Jump to this image and expand its alt-text editor."
                      onClick={() => onReveal(image.path, true)}
                    >
                      <ArrowUpRight />
                    </IconButton>
                  </div>
                  {image.alt.trim() ? (
                    <p className="resource-description">{image.alt}</p>
                  ) : (
                    <span className="missing-alt-badge">Missing ALT</span>
                  )}
                </div>
              ),
            )}
      </div>
    </ScrollArea>
  );
}

function ResourceThumbnail({ url, alt }: { url: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  return url && !failed ? (
    <img
      src={url}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  ) : (
    <span className="resource-image-unavailable">
      <ImageOff aria-hidden="true" /> Image unavailable
    </span>
  );
}
