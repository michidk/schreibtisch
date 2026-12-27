import { SelectField } from './select-field';
import { useEffect, useRef, useState } from 'react';
import { useIsFetching, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import {
  publicAIConfigurationSchema,
  taskNames,
  taskLabels,
  taskAssignment,
  writingTasks,
  type AITask,
} from '../modules/ai/config';
import type { z } from 'zod';
import { Button } from './ui/button';
import { IconButton } from './icon-button';
import { ActionTooltip } from './action-tooltip';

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
      <h2>AI setup</h2>
      <p>
        Choose one writing model for chat, autocomplete, editing, chat titles,
        voice cleanup, and document knowledge. Images and dictation need their
        own supported models. Individual writing overrides are optional.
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
  const [showOverrides, setShowOverrides] = useState(false);
  const configured = (task: AITask) => {
    const assignment = taskAssignment(value, task);
    return (
      !!assignment.model &&
      value.providers.some(
        (provider) => provider.id === assignment.providerId,
      ) &&
      !!(
        config.credentials[assignment.providerId] || keys[assignment.providerId]
      )
    );
  };
  const missing = taskNames.filter(
    (task) => !value.tasks[task].disabled && !configured(task),
  );
  const overrides = writingTasks.filter(
    (task) => value.tasks[task].providerId || value.tasks[task].disabled,
  );
  const disabled = taskNames.filter((task) => value.tasks[task].disabled);
  const renderTask = (task: AITask) => {
    const assignment = value.tasks[task];
    const inherits = writingTasks.some((writingTask) => writingTask === task);
    const shared = inherits && !assignment.providerId && !assignment.disabled;
    return (
      <div className="provider-task" key={task}>
        <strong>
          {task === 'chat' ? 'Writing AI · shared default' : taskLabels[task]}
        </strong>
        <label>
          Provider
          <SelectField
            aria-label={`${taskLabels[task]} provider`}
            value={assignment.disabled ? '@disabled' : assignment.providerId}
            onValueChange={(providerId) =>
              setValue((old) => ({
                ...old,
                tasks: {
                  ...old.tasks,
                  [task]: {
                    providerId: providerId === '@disabled' ? '' : providerId,
                    model: providerId ? old.tasks[task].model : '',
                    ...(providerId === '@disabled' ? { disabled: true } : {}),
                  },
                },
              }))
            }
            options={[
              {
                value: '',
                label: inherits ? 'Use shared writing model' : 'Not configured',
              },
              ...(inherits
                ? [{ value: '@disabled', label: 'Turn off this feature' }]
                : []),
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
            aria-label={`${taskLabels[task]} model`}
            value={shared ? '' : assignment.model}
            disabled={!assignment.providerId || assignment.disabled}
            placeholder={
              shared
                ? value.tasks.chat.model || 'Choose a writing model first'
                : ''
            }
            onChange={(event) =>
              setValue((old) => ({
                ...old,
                tasks: {
                  ...old.tasks,
                  [task]: { ...old.tasks[task], model: event.target.value },
                },
              }))
            }
          />
        </label>
        <p className="pane-hint provider-task-status">
          {assignment.disabled
            ? 'Explicitly turned off.'
            : shared
              ? 'Follows the shared writing provider and model automatically.'
              : task === 'chat'
                ? 'All writing features use this unless you choose an override below.'
                : task === 'image'
                  ? 'Requires image generation and image editing support, not a text model.'
                  : task === 'transcription'
                    ? 'Requires an audio transcription model and /audio/transcriptions support.'
                    : 'Uses this provider and model instead of the shared writing default.'}
        </p>
      </div>
    );
  };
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
                description="Remove this provider. Its writing overrides return to the shared default; image and dictation models need reassignment."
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
        {renderTask('chat')}
        {renderTask('image')}
        {renderTask('transcription')}
        <ActionTooltip
          label={
            showOverrides
              ? 'Hide individual writing models'
              : 'Show individual writing models'
          }
          description="Optionally use a faster model for autocomplete or chat titles, or explicitly turn off individual writing features."
        >
          <Button
            variant="secondary"
            className="provider-overrides-toggle"
            aria-expanded={showOverrides}
            aria-controls="writing-model-overrides"
            onClick={() => setShowOverrides(!showOverrides)}
          >
            {showOverrides
              ? 'Hide writing overrides'
              : `Writing overrides (${overrides.length ? `${overrides.length} set` : 'optional'})`}
          </Button>
        </ActionTooltip>
        <div id="writing-model-overrides" hidden={!showOverrides}>
          {writingTasks.map(renderTask)}
        </div>
        <p className="pane-hint" role="status">
          {missing.length
            ? `Still needs configuration: ${missing.map((task) => taskLabels[task]).join(', ')}.`
            : 'Every enabled feature has a provider, model, and API key. Model and endpoint support still depend on your provider.'}
        </p>
        {disabled.length > 0 && (
          <p className="pane-hint">
            Turned off: {disabled.map((task) => taskLabels[task]).join(', ')}.
          </p>
        )}
        <label className="default-tag-option">
          <input
            type="checkbox"
            checked={value.refineVoice}
            disabled={
              !value.refineVoice &&
              (!configured('transcription') || !configured('voiceRefinement'))
            }
            onChange={(event) =>
              setValue({ ...value, refineVoice: event.target.checked })
            }
          />
          Refine voice input
        </label>
        <p className="pane-hint">
          Correct transcription, punctuation, and terminology using nearby text
          and document knowledge. You can compare the original transcript before
          inserting. Requires configured transcription and a writing model.
        </p>
        <label className="default-tag-option">
          <input
            type="checkbox"
            checked={value.automaticKnowledge}
            disabled={!value.automaticKnowledge && !configured('distillation')}
            onChange={(event) =>
              setValue({ ...value, automaticKnowledge: event.target.checked })
            }
          />
          Refresh document knowledge automatically
        </label>
        <p className="pane-hint">
          Check changed documents every minute, wait for a pause in editing, and
          refresh after substantial changes or ten minutes. Uses the shared
          writing model unless you override Document knowledge. This sends
          changed document context to your provider automatically.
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
