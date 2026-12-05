import { DefaultTagToggle } from './default-tag-toggle';
import { TagUsageSelect } from './tag-usage-select';
import { tagKinds, type TagKind } from '../modules/tags/schema';
import { IconButton } from './icon-button';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Trash2, Plus } from 'lucide-react';
import { api, okSchema } from '../lib/api';
import {
  tagFieldsSchema,
  tagListSchema,
  tagSchema,
  type Tag,
} from '../modules/tags/schema';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { TagBadge } from './tag-picker';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './ui/dialog';

export function TagSettings({
  projectId = null,
}: {
  projectId?: string | null;
}) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['tag-definitions', projectId],
    queryFn: () =>
      api(
        `/api/tags${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''}`,
        tagListSchema,
      ),
  });
  const [editing, setEditing] = useState<Tag | null>(null);
  const [deleting, setDeleting] = useState<Tag | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [allowedKinds, setAllowedKinds] = useState<TagKind[]>([...tagKinds]);
  const [color, setColor] = useState('#8b92df');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const reset = () => {
    setEditing(null);
    setName('');
    setDescription('');
    setColor('#8b92df');
    setAllowedKinds([...tagKinds]);
  };
  const invalidate = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['tag-definitions'] }),
      client.invalidateQueries({ queryKey: ['tags'] }),
      client.invalidateQueries({ queryKey: ['default-document-tags'] }),
    ]);
  };
  return (
    <section className="settings-section tag-settings">
      <h2>{projectId ? 'Project tags' : 'Global tags'}</h2>
      <p>
        {projectId
          ? 'Available in this project alongside global tags. Choose where each tag can be used.'
          : 'Available across every project. Project settings can define additional tags.'}
      </p>
      {!projectId && (
        <p className="pane-hint">
          Turn on Default to apply a tag to new documents. Use on controls where
          a tag is available.
        </p>
      )}
      {query.isPending && <p>Loading tags…</p>}
      {query.error && (
        <p role="alert" className="field-conflict">
          Could not load tags.
        </p>
      )}
      {query.data?.map((tag) => (
        <div className="tag-definition" key={tag.id}>
          <div className="tag-definition-details">
            <TagBadge tag={tag} />
            {tag.description && <p>{tag.description}</p>}
          </div>
          <div className="tag-definition-controls">
            <TagUsageSelect
              value={tag.allowedKinds}
              disabled={busy}
              onChange={async (kinds) => {
                setBusy(true);
                setError('');
                try {
                  await api(`/api/tags/${tag.id}`, tagSchema, {
                    method: 'PUT',
                    body: { ...tag, allowedKinds: kinds },
                  });
                  await invalidate();
                } catch (error) {
                  setError(
                    error instanceof Error
                      ? error.message
                      : 'Could not update tag usage',
                  );
                } finally {
                  setBusy(false);
                }
              }}
            />
            {!projectId && <DefaultTagToggle tag={tag} />}
            <div className="tag-definition-actions">
              <IconButton
                variant="ghost"
                size="icon-xs"
                aria-label={`Edit ${tag.name} tag`}
                disabled={busy}
                onClick={() => {
                  setEditing(tag);
                  setName(tag.name);
                  setDescription(tag.description);
                  setColor(tag.color);
                  setAllowedKinds(tag.allowedKinds);
                  setError('');
                }}
              >
                <Pencil />
              </IconButton>
              <IconButton
                variant="ghost"
                size="icon-xs"
                aria-label={`Delete ${tag.name} tag`}
                disabled={busy}
                onClick={() => setDeleting(tag)}
              >
                <Trash2 />
              </IconButton>
            </div>
          </div>
        </div>
      ))}
      <form
        className="tag-form"
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          setError('');
          try {
            const fields = tagFieldsSchema.parse({
              name,
              description,
              color,
              allowedKinds,
            });
            await api(
              `/api/tags${editing ? `/${editing.id}` : ''}`,
              tagSchema,
              {
                method: editing ? 'PUT' : 'POST',
                body: {
                  ...fields,
                  projectId,
                  ...(editing ? { revision: editing.revision } : {}),
                },
              },
            );
            reset();
            await invalidate();
          } catch (error) {
            setError(
              error instanceof Error ? error.message : 'Could not save tag',
            );
          } finally {
            setBusy(false);
          }
        }}
      >
        <h3>{editing ? `Edit ${editing.name}` : 'New tag'}</h3>
        <label className="tag-field">
          Name
          <Input
            aria-label="Tag name"
            placeholder="Name"
            maxLength={60}
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
            disabled={busy}
          />
        </label>
        <label className="tag-field">
          Description
          <Input
            aria-label="Tag description"
            placeholder="Description (optional)"
            maxLength={500}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            disabled={busy}
          />
        </label>
        <div className="tag-form-options">
          <div
            className="tag-color-options"
            role="group"
            aria-label="Tag color"
          >
            {[
              '#8b92df',
              '#58a6ff',
              '#3fb950',
              '#d29922',
              '#f0883e',
              '#f85149',
              '#db61a2',
              '#8b949e',
            ].map((swatch) => (
              <IconButton
                key={swatch}
                size="icon-xs"
                aria-label={`Use color ${swatch}`}
                aria-pressed={color.toLowerCase() === swatch}
                className="tag-color-swatch"
                style={{ backgroundColor: swatch }}
                disabled={busy}
                onClick={() => setColor(swatch)}
              >
                <span />
              </IconButton>
            ))}
          </div>
          <Input
            aria-label="Tag hex color"
            value={color}
            maxLength={7}
            onChange={(event) => setColor(event.target.value)}
            disabled={busy}
          />
          <TagUsageSelect
            value={allowedKinds}
            onChange={setAllowedKinds}
            disabled={busy}
          />
        </div>
        <div className="tag-form-actions">
          <Button type="submit" size="sm" disabled={busy || !name.trim()}>
            {!editing && <Plus size={14} />}
            {editing ? 'Save tag' : 'Create tag'}
          </Button>
          {editing && (
            <Button
              variant="ghost"
              type="button"
              size="sm"
              disabled={busy}
              onClick={reset}
            >
              Cancel
            </Button>
          )}
        </div>
      </form>
      {error && (
        <p role="alert" className="field-conflict">
          {error}
        </p>
      )}
      <Dialog
        open={!!deleting}
        onOpenChange={(open) => {
          if (!open && !busy) setDeleting(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete tag?</DialogTitle>
          </DialogHeader>
          <p>
            Remove “{deleting?.name}” and its assignments? The tagged content
            will be kept.
          </p>
          {error && (
            <p role="alert" className="field-conflict">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => setDeleting(null)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={async () => {
                if (!deleting) return;
                setBusy(true);
                setError('');
                try {
                  await api(`/api/tags/${deleting.id}`, okSchema, {
                    method: 'DELETE',
                    body: { revision: deleting.revision },
                  });
                  if (editing?.id === deleting.id) reset();
                  setDeleting(null);
                  await invalidate();
                } catch (error) {
                  setError(
                    error instanceof Error
                      ? error.message
                      : 'Could not delete tag',
                  );
                } finally {
                  setBusy(false);
                }
              }}
            >
              Delete tag
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
