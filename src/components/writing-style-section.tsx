import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import {
  styleKey,
  writingStyleSchema,
  type StyleTarget,
} from '../modules/settings/writing-style';
import { TextSection } from './text-section';

export function WritingStyleSection({ target }: { target: StyleTarget }) {
  const client = useQueryClient();
  const key = styleKey(target);
  const endpoint = `/api/writing-style/${target.scope}${target.scope === 'global' ? '' : `/${target.id}`}`;
  const query = useQuery({
    queryKey: ['writing-style', key],
    queryFn: () => api(endpoint, writingStyleSchema),
  });
  const [error, setError] = useState('');
  return (
    <>
      {(error || query.error) && (
        <p role="alert" className="field-conflict">
          {error || query.error?.message}
        </p>
      )}
      {query.isPending && <p className="pane-hint">Loading writing style…</p>}
      {query.data && (
        <>
          <TextSection
            label="Writing style"
            generation={{ kind: 'writing-style', target }}
            value={query.data.specification}
            revision={query.data.revision}
            storageKey={`schreibtisch.buffer:${key}`}
            hint={
              target.scope === 'global'
                ? 'Your default voice and writing habits. Projects and documents can add more specific preferences.'
                : target.scope === 'project'
                  ? 'Style shared by this project’s documents. Combines with the global style; document preferences take precedence.'
                  : 'Style specific to this document. Overrides conflicting project and global preferences.'
            }
            onSave={async (specification, revision) => {
              try {
                const saved = await api(endpoint, writingStyleSchema, {
                  method: 'PUT',
                  body: { specification, revision },
                });
                client.setQueryData(['writing-style', key], saved);
                setError('');
                void client.invalidateQueries();
              } catch (error) {
                setError(
                  error instanceof Error
                    ? error.message
                    : 'Could not save writing style',
                );
                throw error;
              }
            }}
          />
          {query.data.summary && (
            <details className="writing-style-summary">
              <summary>Autocomplete summary</summary>
              <p>{query.data.summary}</p>
            </details>
          )}
        </>
      )}
    </>
  );
}
