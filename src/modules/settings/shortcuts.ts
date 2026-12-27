import type { ShortcutOverrides } from './schema';
import {
  formattingCommands,
  selectionCommands,
} from '../documents/editor-commands';
import { reviewPresets } from '../documents/document-review';
import { documentSettingsSections } from './document-settings';
import { contextTabs } from '../../routes/-components/context-navigation';

export type ShortcutAction = {
  id: string;
  label: string;
  group: string;
  defaultHotkey?: string;
  /** Runs only while the document editor has focus. */
  editor?: boolean;
};

/** Every command palette action that can have a shortcut. Ids match the palette commands. */
export const shortcutActions: ShortcutAction[] = [
  {
    id: 'command-palette',
    label: 'Open command palette',
    group: 'General',
    defaultHotkey: 'Mod+K',
  },
  { id: 'left', label: 'Show or hide documents sidebar', group: 'View' },
  { id: 'right', label: 'Show or hide context sidebar', group: 'View' },
  { id: 'zen', label: 'Enter or exit Zen mode', group: 'View' },
  {
    id: 'toggle-annotations',
    label: 'Show or hide annotations',
    group: 'View',
  },
  ...contextTabs.map((pane) => ({
    id: `pane-${pane}`,
    label: `Open ${pane.toLowerCase()}`,
    group: 'View',
  })),
  ...formattingCommands.map((command) => ({
    id: command.id,
    label: command.label,
    group: 'Formatting',
    editor: true,
    defaultHotkey: (
      { bold: 'Mod+B', italic: 'Mod+I', underline: 'Mod+U' } as Record<
        string,
        string
      >
    )[command.id],
  })),
  {
    id: 'link',
    label: 'Insert or edit link',
    group: 'Formatting',
    editor: true,
  },
  { id: 'table', label: 'Insert table', group: 'Insert', editor: true },
  { id: 'embed', label: 'Insert embed', group: 'Insert', editor: true },
  ...selectionCommands.map((command) => ({
    id: command.id,
    label: command.label,
    group: command.id === 'note' ? 'Notes' : 'AI',
    editor: true,
  })),
  { id: 'ask-ai', label: 'Ask AI', group: 'AI' },
  { id: 'titles', label: 'Suggest alternative titles', group: 'AI' },
  {
    id: 'learn-style',
    label: 'Learn writing style from this document',
    group: 'AI',
  },
  ...reviewPresets.map((preset) => ({
    id: `review-${preset.id}`,
    label: `Review document: ${preset.label}`,
    group: 'AI',
  })),
  { id: 'new-document', label: 'Create a new document', group: 'Documents' },
  { id: 'rename', label: 'Rename document', group: 'Documents' },
  { id: 'duplicate', label: 'Duplicate document', group: 'Documents' },
  { id: 'export', label: 'Export Markdown', group: 'Documents' },
  { id: 'versions', label: 'Version history', group: 'Documents' },
  { id: 'checkpoint', label: 'Save a document version', group: 'Documents' },
  { id: 'archive', label: 'Archive document', group: 'Documents' },
  { id: 'delete', label: 'Delete document…', group: 'Documents' },
  { id: 'archived', label: 'Browse archived documents', group: 'Documents' },
  {
    id: 'document-settings',
    label: 'Open document settings',
    group: 'Documents',
  },
  ...documentSettingsSections.map((section) => ({
    id: `document-settings-${section}`,
    label: `Document settings: ${section.toLowerCase()}`,
    group: 'Documents',
  })),
  {
    id: 'document-knowledge',
    label: 'Open knowledge and special terms',
    group: 'Documents',
  },
  {
    id: 'refresh-knowledge',
    label: 'Refresh document knowledge',
    group: 'Documents',
  },
  ...(['Links', 'Images'] as const).map((kind) => ({
    id: `add-resource-${kind}`,
    label: kind === 'Links' ? 'Add link to document' : 'Add image to document',
    group: 'Documents',
  })),
  { id: 'back-document', label: 'Back to document', group: 'Navigation' },
  { id: 'writing', label: 'Back to writing', group: 'Navigation' },
  { id: 'new-project', label: 'Create a new project', group: 'Projects' },
  { id: 'project-settings', label: 'Open project settings', group: 'Projects' },
  {
    id: 'archived-projects',
    label: 'Browse archived projects',
    group: 'Projects',
  },
  { id: 'settings', label: 'Open global settings', group: 'Settings' },
  ...['light', 'dark', 'system'].map((theme) => ({
    id: `theme-${theme}`,
    label: `Use ${theme} theme`,
    group: 'Settings',
  })),
];

/** Default shortcuts with the user's changes applied. Unassigned actions are omitted. */
export function effectiveShortcuts(overrides: ShortcutOverrides) {
  const result: Record<string, string> = {};
  for (const action of shortcutActions) {
    const hotkey =
      action.id in overrides ? overrides[action.id] : action.defaultHotkey;
    if (hotkey) result[action.id] = hotkey;
  }
  return result;
}
