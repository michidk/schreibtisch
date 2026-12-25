import { SelectField } from './select-field';
import { useEffect, useRef, useState } from 'react';
import { useIsFetching, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import {
  publicAIConfigurationSchema,
  taskNames,
  taskLabels,
} from '../modules/ai/config';
import type { z } from 'zod';
import { Button } from './ui/button';
import { IconButton } from './icon-button';

export function ProviderSettings() {
  const section = useRef<HTMLElement>(null);
  const scrolled = useRef(false);
  const fetching = useIsFetching();
  const query = useQuery({
    queryKey: ['ai-providers'],
    queryFn: () => api('/api/settings/providers', publicAIConfigurationSchema),
  });
  useEffect(() => {
    if (
      scrolled.current ||
      fetching ||
      query.isPending ||
      window.location.hash !== '#ai-providers'
    )
      return;
    const frame = requestAnimationFrame(() => {
      section.current?.scrollIntoView({ block: 'start' });
      scrolled.current = true;
    });
    return () => cancelAnimationFrame(frame);
  }, [fetching, query.isPending]);
  return (
    <section ref={section} className="settings-section" id="ai-providers">
      <h2>AI providers and tasks</h2>
      <p>
        Choose an API server and model for each task. Codex and Claude models
        can use your existing gateway. Transcription needs a provider that
        supports audio transcription.
      </p>
      {query.isPending && <p>Loading providers…</p>}
      {query.error && <p role="alert">{query.error.message}</p>}
      {query.data && (
        <ProviderForm key={query.data.revision} config={query.data} />
      )}
    </section>
  );
}
function ProviderForm({
  config,
}: {
  config: z.infer<typeof publicAIConfigurationSchema>;
}) {
  const client = useQueryClient();
  const [value, setValue] = useState(config.value);
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const updateProvider = (
    id: string,
    patch: Partial<(typeof value.providers)[number]>,
  ) =>
    setValue((old) => ({
      ...old,
      providers: old.providers.map((provider) =>
        provider.id === id ? { ...provider, ...patch } : provider,
      ),
    }));
  return (
    <form
      className="provider-settings-form"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setError('');
        try {
          const saved = await api(
            '/api/settings/providers',
            publicAIConfigurationSchema,
            { method: 'PUT', body: { value, keys, revision: config.revision } },
          );
          setKeys({});
          client.setQueryData(['ai-providers'], saved);
          await client.invalidateQueries();
        } catch (error) {
          setError(
            error instanceof Error ? error.message : 'Could not save providers',
          );
        } finally {
          setBusy(false);
        }
      }}
    >
      <fieldset disabled={busy} className="provider-settings-fields">
        {value.providers.map((provider) => (
          <div className="provider-settings-card" key={provider.id}>
            <div className="provider-settings-heading">
              <strong>{provider.name}</strong>
              <IconButton
                aria-label={`Remove ${provider.name}`}
                description="Remove this provider from the configuration. Reassign its tasks before saving."
                onClick={() => {
                  const tasks = { ...value.tasks };
                  for (const task of taskNames) {
                    if (tasks[task].providerId === provider.id)
                      tasks[task] = { ...tasks[task], providerId: '' };
                  }
                  setValue({
                    ...value,
                    providers: value.providers.filter(
                      (item) => item.id !== provider.id,
                    ),
                    tasks,
                  });
                }}
              >
                <Trash2 />
              </IconButton>
            </div>
            <label>
              Name
              <input
                className="field"
                value={provider.name}
                onChange={(event) =>
                  updateProvider(provider.id, { name: event.target.value })
                }
                required
              />
            </label>
            <label>
              API protocol
              <SelectField
                aria-label="API protocol"
                value={provider.protocol}
                onValueChange={(protocol) =>
                  updateProvider(provider.id, {
                    protocol:
                      publicAIConfigurationSchema.shape.value.shape.providers.element.shape.protocol.parse(
                        protocol,
                      ),
                  })
                }
                options={[
                  { value: 'responses', label: 'OpenAI Responses' },
                  {
                    value: 'chat',
                    label: 'OpenAI-compatible Chat Completions',
                  },
                  { value: 'anthropic', label: 'Anthropic Messages' },
                ]}
              />
            </label>
            <label>
              API base URL
              <input
                type="url"
                className="field"
                value={provider.baseURL}
                onChange={(event) =>
                  updateProvider(provider.id, { baseURL: event.target.value })
                }
                placeholder="https://api.openai.com/v1"
                required
              />
            </label>
            <label>
              API key
              <input
                type="password"
                autoComplete="new-password"
                className="field"
                value={keys[provider.id] ?? ''}
                placeholder={
                  config.credentials[provider.id]
                    ? 'Configured · leave blank to keep'
                    : 'Enter API key'
                }
                onChange={(event) =>
                  setKeys({ ...keys, [provider.id]: event.target.value })
                }
              />
            </label>
          </div>
        ))}
        <Button
          variant="secondary"
          size="sm"
          onClick={() =>
            setValue({
              ...value,
              providers: [
                ...value.providers,
                {
                  id: crypto.randomUUID(),
                  name: 'New provider',
                  protocol: 'chat',
                  baseURL: 'https://api.openai.com/v1',
                },
              ],
            })
          }
        >
          <Plus />
          Add provider
        </Button>
        <p className="pane-hint">
          Keys are kept on the server and never returned to the browser. Enter a
          new key when changing a server address.
        </p>
        {taskNames.map((task) => (
          <div className="provider-task" key={task}>
            <strong>{taskLabels[task]}</strong>
            <label>
              Provider
              <SelectField
                aria-label={`${taskLabels[task]} provider`}
                value={value.tasks[task].providerId}
                onValueChange={(providerId) =>
                  setValue({
                    ...value,
                    tasks: {
                      ...value.tasks,
                      [task]: { ...value.tasks[task], providerId },
                    },
                  })
                }
                options={[
                  { value: '', label: 'Not configured' },
                  ...value.providers
                    .filter(
                      (provider) =>
                        !['image', 'transcription'].includes(task) ||
                        provider.protocol !== 'anthropic',
                    )
                    .map((provider) => ({
                      value: provider.id,
                      label: provider.name,
                    })),
                ]}
              />
            </label>
            <label>
              Model
              <input
                className="field"
                value={value.tasks[task].model}
                onChange={(event) =>
                  setValue({
                    ...value,
                    tasks: {
                      ...value.tasks,
                      [task]: {
                        ...value.tasks[task],
                        model: event.target.value,
                      },
                    },
                  })
                }
              />
            </label>
          </div>
        ))}
        <label className="default-tag-option">
          <input
            type="checkbox"
            checked={value.refineVoice}
            onChange={(event) =>
              setValue({ ...value, refineVoice: event.target.checked })
            }
          />
          Refine voice input
        </label>
        <p className="pane-hint">
          Correct transcription, punctuation, and terminology using nearby text
          and document knowledge. You can compare the original transcript before
          inserting.
        </p>
        <label className="default-tag-option">
          <input
            type="checkbox"
            checked={value.automaticKnowledge}
            onChange={(event) =>
              setValue({ ...value, automaticKnowledge: event.target.checked })
            }
          />
          Refresh document knowledge automatically
        </label>
        <p className="pane-hint">
          Check changed documents every minute, wait for a pause in editing, and
          refresh after substantial changes or ten minutes. Uses the Document
          knowledge model.
        </p>
      </fieldset>
      {error && (
        <p role="alert" className="field-conflict">
          {error}
        </p>
      )}
      <Button type="submit" disabled={busy}>
        {busy ? 'Saving…' : 'Save AI configuration'}
      </Button>
    </form>
  );
}
