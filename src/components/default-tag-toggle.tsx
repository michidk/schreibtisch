import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { defaultDocumentTagsSchema, type Tag } from '../modules/tags/schema';
import { Switch } from './ui/switch';
import { ActionTooltip } from './action-tooltip';

export function DefaultTagToggle({ tag }: { tag: Tag }) {
  const client = useQueryClient();
  const defaults = useQuery({
    queryKey: ['default-document-tags'],
    queryFn: () => api('/api/default-document-tags', defaultDocumentTagsSchema),
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <div className="tag-default-control">
      <ActionTooltip
        label="Default for new documents"
        description={
          tag.allowedKinds.includes('document')
            ? 'Automatically apply this tag to new documents in every project. Existing documents are unchanged.'
            : 'Enable Documents in Use on before making this a default tag.'
        }
      >
        <label className="tag-default-toggle">
          <Switch
            aria-label={`Apply ${tag.name} to new documents`}
            checked={defaults.data?.tagIds.includes(tag.id) ?? false}
            disabled={
              busy || !defaults.data || !tag.allowedKinds.includes('document')
            }
            onCheckedChange={async (checked) => {
              if (!defaults.data) return;
              setBusy(true);
              setError('');
              try {
                const saved = await api(
                  '/api/default-document-tags',
                  defaultDocumentTagsSchema,
                  {
                    method: 'PUT',
                    body: {
                      tagIds: checked
                        ? [...defaults.data.tagIds, tag.id]
                        : defaults.data.tagIds.filter((id) => id !== tag.id),
                      revision: defaults.data.revision,
                    },
                  },
                );
                client.setQueryData(['default-document-tags'], saved);
              } catch (error) {
                setError(
                  error instanceof Error
                    ? error.message
                    : 'Could not save default',
                );
                void defaults.refetch();
              } finally {
                setBusy(false);
              }
            }}
          />
          <span>Default</span>
        </label>
      </ActionTooltip>
      {(error || defaults.error) && (
        <span role="alert" className="field-conflict">
          {error || defaults.error?.message}
        </span>
      )}
    </div>
  );
}
