import { useQuery } from '@tanstack/react-query';
import { useHotkeys, type Hotkey } from '@tanstack/react-hotkeys';
import { api } from './api';
import { shortcutSettingsSchema } from '../modules/settings/schema';
import {
  effectiveShortcuts,
  shortcutActions,
} from '../modules/settings/shortcuts';
import type { AppCommand } from '../components/command-palette';

export const shortcutSettingsQuery = {
  queryKey: ['shortcut-settings'],
  queryFn: () => api('/api/settings/shortcuts', shortcutSettingsSchema),
};

/** Shortcut per action id. Defaults apply until the saved settings load. */
export function useShortcuts() {
  const query = useQuery(shortcutSettingsQuery);
  return effectiveShortcuts(query.data?.value ?? {});
}

const editorActions = new Set(
  shortcutActions.filter((action) => action.editor).map((action) => action.id),
);
const editorFocused = () =>
  !!document.activeElement?.closest('[data-slate-editor]');

/**
 * Registers the configured shortcuts for the command palette and the given
 * commands. `beforeRun` can refresh state or veto a command by returning false.
 */
export function useCommandShortcuts(
  commands: AppCommand[],
  onTogglePalette: () => void,
  beforeRun?: (command: AppCommand) => boolean,
) {
  const shortcuts = useShortcuts();
  const palette = shortcuts['command-palette'];
  useHotkeys(
    [
      ...(palette
        ? [
            {
              hotkey: palette as Hotkey,
              callback: onTogglePalette,
              options: { ignoreInputs: false },
            },
          ]
        : []),
      ...commands.flatMap((command) => {
        const hotkey = shortcuts[command.id];
        if (!hotkey) return [];
        return [
          {
            hotkey: hotkey as Hotkey,
            callback: () => {
              if (beforeRun?.(command) !== false) command.run();
            },
            options: {
              // Formatting and selection actions only apply inside the editor.
              enabled: editorActions.has(command.id)
                ? () => !command.disabled && editorFocused()
                : !command.disabled,
            },
          },
        ];
      }),
    ],
    { requireReset: true },
  );
  return shortcuts;
}
