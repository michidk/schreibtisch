import { ProviderSettings } from '../../../components/provider-settings';
import { FooterSettings } from '../../../components/footer-settings';
import { ShortcutSettings } from '../../../components/shortcut-settings';
import { PropertySettings } from '../../../components/property-settings';
import { TagSettings } from '../../../components/tag-settings';
import { WritingStyleSection } from '../../../components/writing-style-section';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../lib/api';
import {
  globalSettingsSchema,
  revisionedTextSchema,
} from '../../../modules/settings/schema';
import { SettingsLayout } from '../../../modules/settings/settings-layout';
import { TextSection } from '../../../components/text-section';
import { AppearanceMenu } from '../../../components/appearance-menu';

export function GlobalSettings() {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['settings'],
    queryFn: () => api('/api/settings', globalSettingsSchema),
  });
  const [error, setError] = useState('');
  return (
    <SettingsLayout title="Global settings">
      <p className="settings-intro">Defaults for every project and document.</p>
      <section className="settings-section appearance-setting">
        <div>
          <h2>Appearance</h2>
          <p>Choose light, dark, or follow your system.</p>
        </div>
        <AppearanceMenu />
      </section>
      <FooterSettings />
      <ShortcutSettings />
      <TagSettings />
      <PropertySettings />
      {query.isPending && <p>Loading settings…</p>}
      {(error || query.error) && (
        <p role="alert" className="field-conflict">
          {error || query.error?.message}
        </p>
      )}
      {query.data && (
        <>
          <TextSection
            label="Global AI instructions"
            generation={{ kind: 'instructions', target: { scope: 'global' } }}
            value={query.data.instructions.value}
            revision={query.data.instructions.revision}
            storageKey="schreibtisch.buffer:global"
            hint="General guidance for AI research, editing, and chat. Set your prose style separately below."
            onSave={async (value, revision) => {
              try {
                await api('/api/instructions', revisionedTextSchema, {
                  method: 'PUT',
                  body: { value, revision },
                });
                setError('');
                void client.invalidateQueries();
              } catch (e) {
                setError(
                  e instanceof Error
                    ? e.message
                    : 'Could not save instructions',
                );
                throw e;
              }
            }}
          />
          <WritingStyleSection target={{ scope: 'global' }} />
          <ProviderSettings />
          <p className="settings-provider-status">
            {query.data.aiAvailable
              ? 'Side-chat provider configured.'
              : 'Side-chat provider is not configured.'}{' '}
            Configure providers and task models above.
          </p>
        </>
      )}
    </SettingsLayout>
  );
}
