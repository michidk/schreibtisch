import { IconButton } from '../../components/icon-button';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
  resolvedPropertiesSchema,
  type PropertyDefinition,
} from '../../modules/metadata/definitions';
import { Skeleton } from '../../components/ui/skeleton';
import { TagPicker } from '../../components/tag-picker';
import { ScrollArea } from '../../components/ui/scroll-area';
import { useState } from 'react';
import { Plus, Pencil, X } from 'lucide-react';
import { api, type Document } from '../../lib/api';
import {
  metadataValueSchema,
  type MetadataValue,
  type ImageValue,
} from '../../modules/metadata/schema';
import { z } from 'zod';
import { Button } from '../../components/ui/button';
import { Markdown, MarkdownEditor } from '../../components/markdown';
import { ImagePicker } from './image-picker';
import { ImageActions } from './image-actions';

export function MetadataPane({
  document,
  invalidate,
}: {
  document: Document;
  invalidate: () => void;
}) {
  const definitions = useQuery({
    queryKey: [
      'property-definitions',
      'document',
      document.id,
      document.projectId,
    ],
    queryFn: () =>
      api(
        `/api/documents/${document.id}/metadata-properties`,
        resolvedPropertiesSchema,
      ),
  });
  const available = definitions.data ?? [];
  const empty = available.filter(
    (field) => !Object.hasOwn(document.metadata, field.key),
  );
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [editingRevision, setEditingRevision] = useState<number | null>(null);
  const [type, setType] = useState<MetadataValue['type']>('text');
  const [text, setText] = useState('');
  const [image, setImage] = useState<ImageValue | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async (
    key: string,
    value: MetadataValue | null,
    revision = document.revision,
  ) => {
    const metadata = { ...document.metadata };
    if (value) metadata[key] = value;
    else delete metadata[key];
    await api(`/api/documents/${document.id}`, z.unknown(), {
      method: 'PATCH',
      body: { revision, patch: { metadata } },
    });
    invalidate();
  };
  const edit = (key: string, value: MetadataValue) => {
    setName(key);
    setEditing(key);
    setEditingRevision(document.revision);
    setType(value.type);
    setError('');
    setText(value.type === 'image' ? '' : String(value.value));
    setImage(value.type === 'image' ? value.value : null);
  };
  const fill = (field: PropertyDefinition) => {
    setName(field.key);
    setEditing(field.key);
    setEditingRevision(document.revision);
    setType(field.type);
    setText('');
    setImage(null);
    setError('');
  };
  return (
    <ScrollArea className="pane-scroll">
      <div className="pane-heading">
        <h2>Metadata</h2>
      </div>
      <p className="pane-hint">
        Fill in properties defined in{' '}
        <Link to="/settings">global settings</Link> or{' '}
        <Link
          to="/projects/$projectId/settings"
          params={{ projectId: document.projectId }}
        >
          project settings
        </Link>
        .
      </p>
      {editing !== null && (
        <form
          className="pane-form"
          onSubmit={(event) => {
            event.preventDefault();
            setBusy(true);
            setError('');
            void (async () => {
              const key = name.trim();
              if (!key) throw new Error('Enter a metadata key');
              if (!editing && Object.hasOwn(document.metadata, key))
                throw new Error(
                  'This key already exists. Edit the existing field.',
                );
              const value = metadataValueSchema.parse(
                type === 'image'
                  ? { type, value: image }
                  : type === 'number'
                    ? { type, value: text.trim() ? Number(text) : null }
                    : { type, value: text },
              );
              await save(key, value, editingRevision ?? document.revision);
              setEditingRevision(null);
              setName('');
              setText('');
              setImage(null);
              setEditing(null);
            })()
              .catch((error) =>
                setError(
                  error instanceof z.ZodError
                    ? (error.issues[0]?.message ?? 'Enter a valid value')
                    : error instanceof Error
                      ? error.message
                      : 'Could not save metadata',
                ),
              )
              .finally(() => setBusy(false));
          }}
        >
          <div className="metadata-field-heading">
            <strong>{name}</strong>
            <small>{type}</small>
          </div>
          {type === 'image' ? (
            <ImagePicker
              document={document}
              value={image}
              onChange={setImage}
              invalidate={invalidate}
            />
          ) : type === 'text' ? (
            <MarkdownEditor
              className="field"
              autoFocus
              aria-label="Metadata value"
              placeholder="Value"
              value={text}
              onChange={setText}
              disabled={busy}
            />
          ) : (
            <input
              className="field"
              autoFocus
              aria-label="Metadata value"
              required
              type={type === 'date' ? 'date' : 'number'}
              step="any"
              value={text}
              disabled={busy}
              onChange={(event) => setText(event.target.value)}
            />
          )}
          {error && (
            <p role="alert" className="image-edit-error">
              {error}
            </p>
          )}
          <div className="image-edit-tools">
            {editing && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setEditing(null);
                  setName('');
                  setText('');
                  setImage(null);
                }}
              >
                Cancel
              </Button>
            )}
            <Button
              type="submit"
              size="sm"
              variant="secondary"
              disabled={busy || (type === 'image' && !image)}
            >
              <Plus />
              {editing ? 'Save changes' : 'Save metadata'}
            </Button>
          </div>
        </form>
      )}
      {error && editing === null && (
        <p role="alert" className="field-conflict">
          {error}
        </p>
      )}
      {Object.entries(document.metadata).map(([key, field]) => (
        <div className="metadata-field" key={key}>
          <div className="metadata-field-heading">
            <span>{key}</span>
            <small>{field.type}</small>
            <IconButton
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={`Edit ${key}`}
              disabled={busy || editing !== null}
              onClick={() => edit(key, field)}
            >
              <Pencil />
            </IconButton>
            <IconButton
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={`Remove ${key}`}
              disabled={busy || editing !== null}
              onClick={() =>
                void save(key, null).catch((error) =>
                  setError(
                    error instanceof Error
                      ? error.message
                      : 'Could not remove metadata',
                  ),
                )
              }
            >
              <X />
            </IconButton>
          </div>
          {available.find((definition) => definition.key === key)
            ?.description && (
            <p className="pane-hint">
              {
                available.find((definition) => definition.key === key)
                  ?.description
              }
            </p>
          )}
          <TagPicker
            documentId={document.id}
            target={{ kind: 'metadata', id: key }}
          />
          {field.type === 'image' ? (
            <ImageActions
              imageValue={field.value}
              documentId={document.id}
              onChange={(value) => save(key, { type: 'image', value })}
            >
              <img
                className="metadata-image"
                src={field.value.url}
                alt={field.value.alt}
              />
            </ImageActions>
          ) : field.type === 'text' ? (
            <Markdown>{field.value}</Markdown>
          ) : field.type === 'date' ? (
            <time dateTime={field.value}>
              {new Date(`${field.value}T12:00:00`).toLocaleDateString()}
            </time>
          ) : (
            <span>{field.value.toLocaleString()}</span>
          )}
        </div>
      ))}
      {definitions.isPending && <Skeleton className="h-20 w-full" />}
      {definitions.error && (
        <p role="alert" className="field-conflict">
          {definitions.error.message}
        </p>
      )}
      {empty.map((field) => (
        <div className="metadata-field metadata-empty" key={field.key}>
          <div className="metadata-field-heading">
            <span>{field.key}</span>
            <small>{field.type}</small>
            <IconButton
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Set ${field.key}`}
              disabled={busy || editing !== null}
              onClick={() => fill(field)}
            >
              <Pencil />
            </IconButton>
          </div>
          {field.description && (
            <p className="pane-hint">{field.description}</p>
          )}
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={busy || editing !== null}
            onClick={() => fill(field)}
          >
            Set value
          </Button>
        </div>
      ))}
      {definitions.data?.length === 0 &&
        Object.keys(document.metadata).length === 0 && (
          <p className="pane-hint">
            No properties yet. Define them in global or project settings.
          </p>
        )}
    </ScrollArea>
  );
}
