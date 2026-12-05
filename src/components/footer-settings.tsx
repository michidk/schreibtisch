import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { footerSettingsSchema } from '../modules/settings/schema';

export const footerItemLabels = {
  wpm: 'Words per minute',
  words: 'Words',
  sentences: 'Sentences',
  paragraphs: 'Paragraphs',
  links: 'Links',
  characters: 'Characters',
};

export function FooterSettings() {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['footer-settings'],
    queryFn: () => api('/api/settings/footer', footerSettingsSchema),
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <section className="settings-section">
      <h2>Footer</h2>
      <p>
        Choose the counters shown below every document. WPM weights the last 15
        seconds of typing and fades to zero when you pause. The bars show the
        last minute. Pastes and AI edits are excluded. Characters include
        spaces, excluding paragraph breaks.
      </p>
      {query.isPending && <p>Loading footer settings…</p>}
      {(error || query.error) && (
        <p role="alert" className="field-conflict">
          {error || query.error?.message}
        </p>
      )}
      {query.data &&
        Object.entries(query.data.value).map(([key, checked]) => {
          const field = footerSettingsSchema.shape.value.keyof().parse(key);
          return (
            <label key={field} className="default-tag-option">
              <input
                type="checkbox"
                checked={checked}
                disabled={busy}
                onChange={async (event) => {
                  if (!query.data) return;
                  const value = {
                    ...query.data.value,
                    [field]: event.target.checked,
                  };
                  setBusy(true);
                  setError('');
                  try {
                    const saved = await api(
                      '/api/settings/footer',
                      footerSettingsSchema,
                      {
                        method: 'PUT',
                        body: { value, revision: query.data.revision },
                      },
                    );
                    client.setQueryData(['footer-settings'], saved);
                  } catch (error) {
                    setError(
                      error instanceof Error
                        ? error.message
                        : 'Could not save footer settings',
                    );
                    void query.refetch();
                  } finally {
                    setBusy(false);
                  }
                }}
              />
              {footerItemLabels[field]}
            </label>
          );
        })}
    </section>
  );
}
