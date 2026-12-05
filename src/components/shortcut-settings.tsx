import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  useFormatForDisplay,
  useHotkeyRecorder,
  type Hotkey,
} from '@tanstack/react-hotkeys';
import { RotateCcw, X } from 'lucide-react';
import { api } from '../lib/api';
import { shortcutSettingsQuery } from '../lib/use-command-shortcut';
import {
  shortcutSettingsSchema,
  type ShortcutOverrides,
} from '../modules/settings/schema';
import {
  effectiveShortcuts,
  shortcutActions,
} from '../modules/settings/shortcuts';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { IconButton } from './icon-button';
import { ActionTooltip } from './action-tooltip';

const defaults = Object.fromEntries(
  shortcutActions.map((action) => [action.id, action.defaultHotkey ?? null]),
);
/** Stores only differences from the defaults. */
function assign(
  overrides: ShortcutOverrides,
  id: string,
  hotkey: string | null,
) {
  const next = { ...overrides };
  if (hotkey === defaults[id]) delete next[id];
  else next[id] = hotkey;
  return next;
}

export function ShortcutSettings() {
  const client = useQueryClient();
  const query = useQuery(shortcutSettingsQuery);
  const format = useFormatForDisplay();
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const recording = useRef<string | null>(null);
  const overrides = query.data?.value ?? {};
  const shortcuts = effectiveShortcuts(overrides);
  const save = async (value: ShortcutOverrides, message = '') => {
    if (!query.data) return;
    setBusy(true);
    setError('');
    try {
      const saved = await api(
        '/api/settings/shortcuts',
        shortcutSettingsSchema,
        { method: 'PUT', body: { value, revision: query.data.revision } },
      );
      client.setQueryData(shortcutSettingsQuery.queryKey, saved);
      setNotice(message);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : 'Could not save shortcuts',
      );
      void query.refetch();
    } finally {
      setBusy(false);
    }
  };
  const place = (id: string, hotkey: string | null) => {
    // A key combination runs one action, so it moves from any other action.
    const previous =
      hotkey &&
      shortcutActions.find(
        (action) => action.id !== id && shortcuts[action.id] === hotkey,
      );
    let next = assign(overrides, id, hotkey);
    if (previous) next = assign(next, previous.id, null);
    void save(
      next,
      previous
        ? `${format(hotkey as Hotkey)} was removed from “${previous.label}”.`
        : '',
    );
  };
  const stop = () => {
    recording.current = null;
    setRecordingId(null);
  };
  const recorder = useHotkeyRecorder({
    onRecord: (hotkey) => {
      const id = recording.current;
      stop();
      if (id) place(id, hotkey);
    },
    onClear: () => {
      const id = recording.current;
      stop();
      if (id) place(id, null);
    },
    onCancel: stop,
  });
  const search = filter.trim().toLowerCase();
  const visible = shortcutActions.filter(
    (action) =>
      !search ||
      action.label.toLowerCase().includes(search) ||
      action.group.toLowerCase().includes(search) ||
      (shortcuts[action.id] &&
        format(shortcuts[action.id] as Hotkey)
          .toLowerCase()
          .includes(search)),
  );
  const groups = [...new Set(visible.map((action) => action.group))];
  return (
    <section className="settings-section shortcut-settings">
      <h2>Keyboard shortcuts</h2>
      <p>
        Assign keys to command palette actions. Choose a shortcut, then press
        the new keys. Escape cancels and Backspace removes the shortcut.
        Formatting and selection shortcuts work while the document has focus.
      </p>
      {query.isPending && <p>Loading shortcuts…</p>}
      {(error || query.error) && (
        <p role="alert" className="field-conflict">
          {error || query.error?.message}
        </p>
      )}
      <p role="status" className="pane-hint">
        {notice}
      </p>
      {query.data && (
        <>
          <div className="shortcut-toolbar">
            <Input
              type="search"
              aria-label="Filter shortcuts"
              placeholder="Filter actions or keys"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            />
            {Object.keys(overrides).length > 0 && (
              <ActionTooltip
                label="Reset all shortcuts"
                description="Restore every default shortcut and remove the ones you added."
              >
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => void save({}, 'Shortcuts reset to defaults.')}
                >
                  Reset all
                </Button>
              </ActionTooltip>
            )}
          </div>
          {groups.length === 0 && (
            <p className="pane-hint">No actions match “{filter}”.</p>
          )}
          {groups.map((group) => (
            <div key={group} className="shortcut-group">
              <h3>{group}</h3>
              {visible
                .filter((action) => action.group === group)
                .map((action) => {
                  const hotkey = shortcuts[action.id];
                  const active = recordingId === action.id;
                  return (
                    <div key={action.id} className="shortcut-row">
                      <span className="shortcut-label">{action.label}</span>
                      <div className="shortcut-controls">
                        <ActionTooltip
                          label={
                            active ? 'Recording shortcut' : 'Change shortcut'
                          }
                          description={
                            active
                              ? 'Press the new keys. Escape cancels; Backspace removes the shortcut.'
                              : `Press new keys for “${action.label}”.`
                          }
                        >
                          <Button
                            variant="outline"
                            size="sm"
                            className="shortcut-key"
                            disabled={busy}
                            aria-label={
                              active
                                ? `Recording shortcut for ${action.label}. Press keys, or Escape to cancel.`
                                : `Change shortcut for ${action.label}${hotkey ? `, currently ${format(hotkey as Hotkey)}` : ', not set'}`
                            }
                            onClick={() => {
                              if (active) {
                                recorder.cancelRecording();
                                return;
                              }
                              setNotice('');
                              recording.current = action.id;
                              setRecordingId(action.id);
                              recorder.startRecording();
                            }}
                          >
                            {active ? (
                              'Press keys…'
                            ) : hotkey ? (
                              <kbd>{format(hotkey as Hotkey)}</kbd>
                            ) : (
                              <span className="shortcut-unset">Not set</span>
                            )}
                          </Button>
                        </ActionTooltip>
                        {hotkey && !active && (
                          <IconButton
                            size="icon-sm"
                            aria-label={`Remove shortcut for ${action.label}`}
                            description="The action stays available in the command palette."
                            disabled={busy}
                            onClick={() => place(action.id, null)}
                          >
                            <X />
                          </IconButton>
                        )}
                        {action.id in overrides && !active && (
                          <IconButton
                            size="icon-sm"
                            aria-label={`Reset shortcut for ${action.label}`}
                            description={
                              action.defaultHotkey
                                ? `Restore the default, ${format(action.defaultHotkey as Hotkey)}.`
                                : 'Restore the default: no shortcut.'
                            }
                            disabled={busy}
                            onClick={() =>
                              place(action.id, defaults[action.id] ?? null)
                            }
                          >
                            <RotateCcw />
                          </IconButton>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>
          ))}
        </>
      )}
    </section>
  );
}
