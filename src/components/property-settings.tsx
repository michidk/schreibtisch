import { SelectField } from './select-field';
import { IconButton } from './icon-button';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import {
  metadataTypeSchema,
  propertySettingsSchema,
  type PropertyDefinition,
} from '../modules/metadata/definitions';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './ui/dialog';

export function PropertySettings({
  projectId = null,
}: {
  projectId?: string | null;
}) {
  const client = useQueryClient();
  const url = `/api/metadata-properties${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''}`;
  const query = useQuery({
    queryKey: ['property-definitions', projectId],
    queryFn: () => api(url, propertySettingsSchema),
  });
  const [editing, setEditing] = useState<PropertyDefinition | null>(null);
  const [deleting, setDeleting] = useState<PropertyDefinition | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [type, setType] = useState<PropertyDefinition['type']>('text');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const reset = () => {
    setEditing(null);
    setName('');
    setDescription('');
    setType('text');
  };
  const save = async (fields: PropertyDefinition[]) => {
    if (!query.data) return;
    setBusy(true);
    setError('');
    try {
      await api(url, propertySettingsSchema, {
        method: 'PUT',
        body: { fields, revision: query.data.revision },
      });
      reset();
      setDeleting(null);
      await client.invalidateQueries({ queryKey: ['property-definitions'] });
    } catch (error) {
      setError(
        error instanceof Error ? error.message : 'Could not save properties',
      );
      void client.invalidateQueries({ queryKey: ['property-definitions'] });
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="settings-section property-settings">
      <h2>{projectId ? 'Project properties' : 'Document properties'}</h2>
      <p>
        {projectId
          ? 'Additional metadata fields for documents in this project. App-wide fields are also available.'
          : 'Metadata fields available to documents in every project.'}
      </p>
      {query.isPending && <p>Loading properties…</p>}
      {query.error && (
        <p role="alert" className="field-conflict">
          {query.error.message}
        </p>
      )}
      {query.data?.fields.map((field) => (
        <div className="property-definition" key={field.key}>
          <div>
            <strong>{field.key}</strong>
            <small>{field.type}</small>
            {field.description && <p>{field.description}</p>}
          </div>
          <div className="tag-definition-actions">
            <IconButton
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Edit ${field.key} property`}
              disabled={busy}
              onClick={() => {
                setEditing(field);
                setName(field.key);
                setDescription(field.description);
                setType(field.type);
                setError('');
              }}
            >
              <Pencil />
            </IconButton>
            <IconButton
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Remove ${field.key} property`}
              disabled={busy}
              onClick={() => {
                setDeleting(field);
                setError('');
              }}
            >
              <Trash2 />
            </IconButton>
          </div>
        </div>
      ))}
      <form
        className="tag-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!query.data) return;
          const field = { key: name.trim(), description, type };
          void save(
            editing
              ? query.data.fields.map((old) =>
                  old.key === editing.key ? field : old,
                )
              : [...query.data.fields, field],
          );
        }}
      >
        <label>
          Property name
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. description"
            maxLength={100}
            required
            disabled={busy || !!editing}
          />
        </label>
        <label>
          Description (optional)
          <Input
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            maxLength={500}
            disabled={busy}
          />
        </label>
        <label>
          Type
          <SelectField
            aria-label="Property type"
            value={type}
            onValueChange={(value) => setType(metadataTypeSchema.parse(value))}
            disabled={busy || !!editing}
            options={metadataTypeSchema.options.map((type) => ({
              value: type,
              label: type[0]!.toUpperCase() + type.slice(1),
            }))}
          />
        </label>
        {editing && (
          <p className="pane-hint">
            Names and types stay fixed to preserve existing values. Create a new
            property to use a different name or type.
          </p>
        )}
        <div className="dialog-actions">
          {editing && (
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={reset}
            >
              Cancel
            </Button>
          )}
          <Button
            type="submit"
            size="sm"
            disabled={busy || !query.data || !name.trim()}
          >
            {editing ? 'Save property' : 'Create property'}
          </Button>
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
            <DialogTitle>Remove property definition?</DialogTitle>
          </DialogHeader>
          <p>
            “{deleting?.key}” will no longer appear as an empty field. Existing
            document values will be kept.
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
              onClick={() => {
                if (deleting && query.data)
                  void save(
                    query.data.fields.filter(
                      (field) => field.key !== deleting.key,
                    ),
                  );
              }}
            >
              Remove definition
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
