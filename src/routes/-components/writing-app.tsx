import { ApplicationNotice } from '../../platform/notice';
import { reviewPresets } from '../../modules/documents/document-review';
import { DocumentTagAccent } from '../../components/document-tag-accent';
import { AddResource } from './add-resource';
import {
  ContextNavigation,
  contextTabs,
  type ContextTab as Tab,
} from './context-navigation';
import {
  documentSettingsSections,
  type DocumentSettingsSection,
} from '../../modules/settings/document-settings';
import { ResourcesPane } from './resources-pane';
import type {
  DocumentResourceIndex,
  DocumentResources,
} from '../../modules/documents/resources';
import { ResponsivePanel } from '../../components/responsive-panel';
import { useMobileLayout } from '../../lib/use-mobile-layout';
import type { SetStateAction } from 'react';
import { ArchivedProjects } from './archived-projects';
import { ActionTooltip } from '../../components/action-tooltip';
import {
  useAnnotationsHidden,
  toggleAnnotations,
} from '../../modules/documents/annotation-preferences';
import { downloadExport } from '../../lib/download-export';
import { IconButton } from '../../components/icon-button';
import { TagPicker } from '../../components/tag-picker';
import { ScrollArea } from '../../components/ui/scroll-area';
import {
  DocumentListSkeleton,
  EditorSkeleton,
  ContextSkeleton,
} from '../../components/writing-skeleton';
import { Chat } from './chat-pane';
import type { Proposal } from '../../modules/documents/document-review';
import { useServerUpdates } from '../../lib/use-server-updates';
import { useCommandShortcuts } from '../../lib/use-command-shortcut';
import { shortcutActions } from '../../modules/settings/shortcuts';
import { useFormatForDisplay, type Hotkey } from '@tanstack/react-hotkeys';
import {
  VersionHistory,
  HistoryPane,
  ArchivedDocuments,
} from './document-history';
import {
  CommandPalette,
  type AppCommand,
} from '../../components/command-palette';
import {
  formattingCommands,
  selectionCommands,
} from '../../modules/documents/editor-commands';
import { LearnWritingStyle } from './learn-writing-style';
import { useTheme } from 'next-themes';
import { TitleAlternatives } from './title-alternatives';
import { useZenMode } from '../../modules/documents/use-zen-mode';
import { DocumentMenu } from './document-menu';
import type { ChatPassage } from '../../modules/documents/chat-passage';
import type { ChatEditorContext } from '../../modules/documents/chat-context';
import type { TextHighlight } from '../../modules/documents/text-highlight';
import { Link, useNavigate } from '@tanstack/react-router';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import {
  WifiOff,
  PanelLeft,
  PanelRight,
  Plus,
  Search,
  Download,
  History,
  Feather,
  X,
  Archive,
  MoreHorizontal,
  Settings2,
  ChevronRight,
  FolderPlus,
  FolderArchive,
  Maximize,
  Minimize,
  WandSparkles,
} from 'lucide-react';
import {
  api,
  projectIndexSchema,
  projectSchema,
  listDocumentSchema,
  documentDetailSchema,
  okSchema,
  type Document,
  type ProjectIndex as ProjectIndexData,
} from '../../lib/api';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogHeader,
} from '../../components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from '../../components/ui/dropdown-menu';
import { ReferencesPane } from './references-pane';
import { NotesPane } from './notes-pane';
import type { EditorHandle } from './editor';
const Editor = lazy(() =>
  import('./editor').then((module) => ({ default: module.Editor })),
);

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : 'Request failed';
export function WritingApp() {
  const annotationsHidden = useAnnotationsHidden();
  const { zen, enter: enterZen, exit: exitZen } = useZenMode();
  const client = useQueryClient();
  const navigate = useNavigate();
  const { setTheme } = useTheme();
  const [commandSelection, setCommandSelection] = useState({
    selection: false,
    link: false,
  });
  const [documentAction, setDocumentAction] = useState<
    'titles' | 'learn' | 'delete' | null
  >(null);
  const [id, setId] = useState<string | null>(() =>
    localStorage.getItem('schreibtisch.document'),
  );
  const [desktopLeft, setDesktopLeft] = useState(true),
    [desktopRight, setDesktopRight] = useState(true),
    [tab, setTab] = useState<Tab>('Chat');
  const mobile = useMobileLayout();
  const [mobilePanel, setMobilePanel] = useState<
    'documents' | 'context' | null
  >(null);
  const left = mobile ? mobilePanel === 'documents' : desktopLeft;
  const right = mobile ? mobilePanel === 'context' : desktopRight;
  const setLeft = (value: SetStateAction<boolean>) => {
    const next = typeof value === 'function' ? value(left) : value;
    if (mobile) setMobilePanel(next ? 'documents' : null);
    else setDesktopLeft(next);
  };
  const setRight = (value: SetStateAction<boolean>) => {
    const next = typeof value === 'function' ? value(right) : value;
    if (mobile) setMobilePanel(next ? 'context' : null);
    else setDesktopRight(next);
  };
  const [projectDialog, setProjectDialog] = useState(false);
  const [projectName, setProjectName] = useState('');
  const [projectBusy, setProjectBusy] = useState(false);
  const [command, setCommand] = useState(false),
    // The palette was opened by typing "/" in the document.
    [slash, setSlash] = useState(false),
    [history, setHistory] = useState(false),
    [archiveOpen, setArchiveOpen] = useState(false),
    [status, setStatus] = useState('Connecting'),
    [error, setError] = useState('');
  const editor = useRef<EditorHandle | null>(null);
  const [chatPassages, setChatPassages] = useState<ChatPassage[]>([]);
  const projectIndex = useQuery({
    queryKey: ['project-index'],
    queryFn: () => api('/api/project-index', projectIndexSchema),
  });
  const detail = useQuery({
    queryKey: ['document', id],
    queryFn: () => api(`/api/documents/${id}`, documentDetailSchema),
    enabled: !!id,
  });
  const document = detail.data;
  const [connection, setConnection] = useState<{
    documentId: string;
    generation: number;
    connected: boolean;
  } | null>(null);
  const offline =
    !!document &&
    connection?.documentId === document.id &&
    connection.generation === document.generation &&
    !connection.connected;
  const [resourceIndex, setResourceIndex] =
    useState<DocumentResourceIndex | null>(null);
  const resources =
    resourceIndex?.documentId === document?.id &&
    resourceIndex?.generation === document?.generation
      ? resourceIndex
      : null;
  const missingAlt =
    resources?.images.filter((image) => !image.alt.trim()).length ?? 0;
  const activeProjects =
    projectIndex.data?.projects.filter((project) => !project.archived) ?? [];
  const [archivedProjectsOpen, setArchivedProjectsOpen] = useState(false);
  const [collapsedProjects, setCollapsedProjects] = useState<string[]>(() => {
    try {
      return z
        .array(z.string())
        .parse(
          JSON.parse(
            localStorage.getItem('schreibtisch.collapsed-projects') ?? '[]',
          ),
        );
    } catch {
      return [];
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(
        'schreibtisch.collapsed-projects',
        JSON.stringify(collapsedProjects),
      );
    } catch {}
  }, [collapsedProjects]);
  const loadingDocument =
    projectIndex.isPending ||
    (!!id && detail.isPending) ||
    (!id && !!projectIndex.data?.documents.length);
  const invalidate = () => {
    void client.invalidateQueries();
  };
  useServerUpdates();
  useEffect(() => {
    if (
      projectIndex.data &&
      !projectIndex.data.documents.some((d) => d.id === id)
    )
      setId(projectIndex.data.documents[0]?.id ?? null);
  }, [projectIndex.data, id]);
  useEffect(() => {
    editor.current = null;
    setChatPassages([]);
    if (id) localStorage.setItem('schreibtisch.document', id);
  }, [id, document?.generation]);
  const run = async (action: () => Promise<unknown>) => {
    try {
      setError('');
      await action();
      invalidate();
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    }
  };
  const create = (requestedProjectId?: string) => {
    const projectId =
      requestedProjectId ?? document?.projectId ?? activeProjects[0]?.id;
    if (!projectId) {
      setProjectDialog(true);
      return Promise.resolve(false);
    }
    return run(async () => {
      const result = await api('/api/documents', listDocumentSchema, {
        method: 'POST',
        body: { title: 'Untitled', projectId },
      });
      await client.cancelQueries({ queryKey: ['project-index'] });
      client.setQueryData<ProjectIndexData>(['project-index'], (current) =>
        current
          ? {
              ...current,
              documents: [
                result,
                ...current.documents.filter((item) => item.id !== result.id),
              ],
            }
          : current,
      );
      setId(result.id);
      if (mobile) setMobilePanel(null);
      setCommand(false);
    });
  };
  const patch = (
    patch: Record<string, unknown>,
    revision = document?.revision,
  ) =>
    run(async () => {
      if (document)
        await api(`/api/documents/${document.id}`, z.unknown(), {
          method: 'PATCH',
          body: { revision, patch },
        });
    });
  const flush = async () => {
    if (!editor.current) throw new Error('Wait for the editor to connect.');
    await editor.current.flush();
  };
  const openDocumentSettings = (
    section: DocumentSettingsSection = 'Instructions',
  ) => {
    if (!document) return;
    void run(async () => {
      await flush();
      localStorage.setItem('schreibtisch.document', document.id);
      setCommand(false);
      await navigate({
        to: '/documents/$documentId/settings',
        params: { documentId: document.id },
        search: { section },
      });
    });
  };
  const [addingResource, setAddingResource] = useState<
    'Links' | 'Images' | null
  >(null);
  const [resourceAtCursor, setResourceAtCursor] = useState(false);
  const addResource = (kind: 'Links' | 'Images', atCursor = false) => {
    if (mobile) setRight(false);
    setResourceAtCursor(atCursor);
    setAddingResource(kind);
  };
  useEffect(() => setAddingResource(null), [id]);
  const [historyVersion, setHistoryVersion] = useState<string | null>(null);
  const exportDocument = () =>
    run(async () => {
      await flush();
      if (id) await downloadExport(id);
    });
  const openPane = (pane: Tab) => {
    if (zen) exitZen();
    setRight(true);
    setTab(pane);
  };
  const openKnowledge = () => {
    if (!document) return;
    void run(async () => {
      await flush();
      setCommand(false);
      await navigate({
        to: '/documents/$documentId/knowledge',
        params: { documentId: document.id },
      });
    });
  };
  const askAI = () => {
    openPane('Chat');
    setTimeout(
      () =>
        globalThis.document
          .querySelector<HTMLTextAreaElement>('[aria-label="Chat message"]')
          ?.focus(),
      0,
    );
  };
  const aiAvailable = projectIndex.data?.aiAvailable ?? false;
  const editingAvailable = projectIndex.data?.aiCapabilities.editing ?? false;
  const commands: AppCommand[] = [
    {
      id: 'archived-projects',
      label: 'Browse archived projects',
      group: 'Projects',
      run: () => setArchivedProjectsOpen(true),
    },
    {
      id: 'toggle-annotations',
      label: annotationsHidden ? 'Show annotations' : 'Hide annotations',
      group: 'View',
      run: toggleAnnotations,
    },
    {
      id: 'ask-ai',
      label: 'Ask AI',
      group: 'AI',
      keywords: ['chat', 'assistant', 'question', 'research'],
      disabled: !document || !aiAvailable,
      run: askAI,
    },
    {
      id: 'titles',
      label: 'Suggest alternative titles',
      group: 'AI',
      disabled: !document || !editingAvailable,
      run: () => setDocumentAction('titles'),
    },
    {
      id: 'learn-style',
      label: 'Learn writing style from this document',
      group: 'AI',
      disabled: !document || !editingAvailable,
      run: () => setDocumentAction('learn'),
    },
    {
      id: 'write',
      label: 'Write with AI…',
      group: 'AI',
      keywords: ['ask', 'generate', 'draft', 'insert'],
      disabled: !document || !editingAvailable,
      run: () => editor.current?.executeCommand('write'),
    },
    ...selectionCommands.map((action) => ({
      id: action.id,
      label: action.label,
      group: action.id === 'note' ? 'Notes' : 'AI',
      disabled:
        !document ||
        (action.id !== 'note' &&
          !(action.id === 'chat' ? aiAvailable : editingAvailable)) ||
        (command && !commandSelection.selection),
      run: () => {
        if ((action.id === 'chat' || action.id === 'note') && zen) exitZen();
        editor.current?.executeCommand(action.id);
      },
    })),
    {
      id: 'new-document',
      label: 'Create a new document',
      group: 'Documents',
      run: () => void create(),
    },
    {
      id: 'rename',
      label: 'Rename document',
      group: 'Documents',
      disabled: !document,
      run: () =>
        setTimeout(() => {
          const input = globalThis.document.querySelector<HTMLInputElement>(
            '[aria-label="Document title"]',
          );
          input?.focus();
          input?.select();
        }, 0),
    },
    {
      id: 'duplicate',
      label: 'Duplicate document',
      group: 'Documents',
      disabled: !document,
      run: () =>
        void run(async () => {
          await flush();
          const copy = await api(
            `/api/documents/${id}/duplicate`,
            listDocumentSchema,
            { method: 'POST' },
          );
          await client.invalidateQueries({ queryKey: ['project-index'] });
          setId(copy.id);
        }),
    },
    {
      id: 'export',
      label: 'Export Markdown',
      group: 'Documents',
      disabled: !document,
      run: () => void exportDocument(),
    },
    {
      id: 'versions',
      label: 'Version history',
      group: 'Documents',
      disabled: !document,
      run: () => openPane('History'),
    },
    {
      id: 'checkpoint',
      label: 'Save a document version',
      group: 'Documents',
      disabled: !document,
      run: () =>
        void run(async () => {
          await flush();
          await api(`/api/documents/${id}/versions`, z.unknown(), {
            method: 'POST',
          });
        }),
    },
    {
      id: 'archive',
      label: 'Archive document',
      group: 'Documents',
      disabled: !document,
      run: () =>
        void run(async () => {
          await flush();
          await api(`/api/documents/${id}/archive`, okSchema, {
            method: 'POST',
          });
        }),
    },
    {
      id: 'delete',
      label: 'Delete document…',
      group: 'Documents',
      disabled: !document,
      run: () => setDocumentAction('delete'),
    },
    {
      id: 'archived',
      label: 'Browse archived documents',
      group: 'Documents',
      run: () => setArchiveOpen(true),
    },
    ...reviewPresets.map((preset) => ({
      id: `review-${preset.id}`,
      label: `Review document: ${preset.label}`,
      group: 'AI',
      disabled: !document || !editingAvailable,
      run: () => editor.current?.reviewDocument(preset.id),
    })),
    {
      id: 'document-settings',
      label: 'Open document settings',
      group: 'Documents',
      disabled: !document,
      run: () => openDocumentSettings(),
    },
    {
      id: 'document-knowledge',
      label: 'Open knowledge and special terms',
      group: 'Documents',
      keywords: ['glossary', 'summary'],
      disabled: !document,
      run: openKnowledge,
    },
    ...documentSettingsSections.map((section) => ({
      id: `document-settings-${section}`,
      label: `Document settings: ${section.toLowerCase()}`,
      keywords:
        section === 'Metadata' ? ['properties'] : ['writing style', 'prompt'],
      group: 'Documents',
      disabled: !document,
      run: () => openDocumentSettings(section),
    })),
    ...(['Links', 'Images'] as const).map((kind) => ({
      id: `add-resource-${kind}`,
      label:
        kind === 'Links' ? 'Add link to document' : 'Add image to document',
      group: 'Insert',
      disabled: !document,
      run: () => addResource(kind, true),
    })),
    ...contextTabs.map((pane) => ({
      id: `pane-${pane}`,
      label: `Open ${pane.toLowerCase()}`,
      group: 'View',
      disabled: !document,
      run: () => openPane(pane),
    })),
    {
      id: 'zen',
      label: zen ? 'Exit Zen mode' : 'Enter Zen mode',
      group: 'View',
      disabled: !document,
      keywords: ['focus', 'fullscreen'],
      run: zen ? exitZen : enterZen,
    },
    {
      id: 'left',
      label: left && !zen ? 'Hide documents sidebar' : 'Show documents sidebar',
      group: 'View',
      run: () => {
        if (zen) {
          exitZen();
          setLeft(true);
        } else setLeft((value) => !value);
      },
    },
    {
      id: 'right',
      label: right && !zen ? 'Hide context sidebar' : 'Show context sidebar',
      group: 'View',
      run: () => {
        if (zen) {
          exitZen();
          setRight(true);
        } else setRight((value) => !value);
      },
    },
    {
      id: 'new-project',
      label: 'Create a new project',
      group: 'Projects',
      run: () => setProjectDialog(true),
    },
    {
      id: 'settings',
      label: 'Global settings',
      group: 'Settings',
      run: () => {
        exitZen();
        void navigate({ to: '/settings' });
      },
    },
    ...['light', 'dark', 'system'].map((theme) => ({
      id: `theme-${theme}`,
      label: `Use ${theme} theme`,
      group: 'Settings',
      run: () => setTheme(theme),
    })),
    ...formattingCommands.map((action) => ({
      id: action.id,
      label: action.label,
      group: 'Formatting',
      disabled: !document || !editor.current,
      run: () => editor.current?.executeCommand(action.id),
    })),
    {
      id: 'link',
      label: 'Insert or edit link',
      group: 'Formatting',
      disabled:
        !document ||
        (command && !commandSelection.selection && !commandSelection.link),
      run: () => editor.current?.executeCommand('link'),
    },
    {
      id: 'table',
      label: 'Insert table',
      group: 'Insert',
      keywords: ['grid', 'rows', 'columns'],
      disabled: !document || !editor.current,
      run: () => editor.current?.executeCommand('table'),
    },
    {
      id: 'embed',
      label: 'Insert embed',
      group: 'Insert',
      keywords: ['youtube', 'video', 'gist', 'github'],
      disabled: !document || !editor.current,
      run: () => editor.current?.executeCommand('embed'),
    },
    ...activeProjects.flatMap<AppCommand>((project) => [
      {
        id: `project-${project.id}`,
        label: 'Project settings',
        subject: project.name,
        group: 'Projects',
        run: () => {
          exitZen();
          void navigate({
            to: '/projects/$projectId/settings',
            params: { projectId: project.id },
          });
        },
      },
      {
        id: `new-${project.id}`,
        label: 'New document in',
        subject: project.name,
        group: 'Projects',
        run: () => void create(project.id),
      },
      {
        id: `move-${project.id}`,
        label: 'Move document to',
        subject: project.name,
        group: 'Projects',
        disabled: !document || document.projectId === project.id,
        run: () => void patch({ projectId: project.id }),
      },
    ]),
    ...(projectIndex.data?.documents ?? []).map((item) => ({
      id: `document-${item.id}`,
      label: item.title,
      keywords: [
        projectIndex.data?.projects.find(
          (project) => project.id === item.projectId,
        )?.name ?? '',
      ],
      group: 'Switch document',
      run: () => {
        setId(item.id);
        if (mobile) setMobilePanel(null);
      },
    })),
  ];
  // Editor commands offered after typing "/" in the document.
  const slashCommands = ['Formatting', 'Insert', 'Notes', 'AI'].flatMap(
    (group) => commands.filter((item) => item.group === group),
  );
  const formatHotkey = useFormatForDisplay();
  const shortcuts = useCommandShortcuts(
    commands,
    () => {
      setCommand((value) => !value);
      setSlash(false);
      setCommandSelection(
        editor.current?.prepareCommand() ?? { selection: false, link: false },
      );
    },
    (item) => {
      if (!shortcutActions.find((action) => action.id === item.id)?.editor)
        return true;
      // Shortcuts act on the live selection, not the one captured when the palette opened.
      const state = editor.current?.prepareCommand();
      if (!state) return false;
      if (item.id === 'link') return state.selection || state.link;
      return selectionCommands.some((action) => action.id === item.id)
        ? state.selection
        : true;
    },
  );
  return (
    <main className={`writing-app${zen ? ' is-zen' : ''}`}>
      {zen && (
        <IconButton
          className="zen-exit"
          variant="ghost"
          size="icon"
          aria-label="Exit Zen mode"
          description="Return to the editor with its sidebars and controls."
          shortcut="Esc"
          onClick={exitZen}
        >
          <Minimize />
        </IconButton>
      )}
      <ResponsivePanel
        resizable
        open={left && !zen}
        onOpenChange={setLeft}
        side="left"
        label="Documents"
        className="document-sidebar"
      >
        <div className="brand">
          <Feather size={19} />
          <span>Schreibtisch</span>
          <IconButton
            variant="ghost"
            size="icon-sm"
            aria-label="Collapse documents"
            onClick={() => setLeft(false)}
          >
            <PanelLeft />
          </IconButton>
        </div>
        <button
          className="search-button"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            setCommandSelection(
              editor.current?.prepareCommand() ?? {
                selection: false,
                link: false,
              },
            );
            setSlash(false);
            setCommand(true);
          }}
        >
          <Search size={15} />
          <span className="search-button-label">
            Search<span className="search-button-extra"> commands</span>
          </span>
          {shortcuts['command-palette'] && (
            <kbd>{formatHotkey(shortcuts['command-palette'] as Hotkey)}</kbd>
          )}
        </button>
        <ScrollArea
          className="document-list"
          contentStyle={{ minWidth: 0, width: '100%' }}
          aria-label="Documents"
          aria-busy={projectIndex.isPending}
          render={<nav />}
        >
          <div className="sidebar-label">
            <span>Projects</span>
            <IconButton
              variant="ghost"
              size="icon-xs"
              aria-label="New project"
              description="Create a project to group related documents."
              onClick={() => setProjectDialog(true)}
            >
              <Plus />
            </IconButton>
          </div>
          {projectIndex.isPending && <DocumentListSkeleton />}
          {activeProjects.map((project) => (
            <div
              key={project.id}
              className="project-group"
              data-collapsed={
                collapsedProjects.includes(project.id) ? '' : undefined
              }
            >
              <div className="project-heading">
                <button
                  type="button"
                  className="project-toggle"
                  aria-expanded={!collapsedProjects.includes(project.id)}
                  onClick={() =>
                    setCollapsedProjects((ids) =>
                      ids.includes(project.id)
                        ? ids.filter((item) => item !== project.id)
                        : [...ids, project.id],
                    )
                  }
                >
                  <ChevronRight className="project-chevron" size={14} />
                  <span className="project-name">{project.name}</span>
                </button>
                <IconButton
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Settings for ${project.name}`}
                  description="Manage instructions, writing style, tags, and properties for this project."
                  nativeButton={false}
                  render={
                    <Link
                      to="/projects/$projectId/settings"
                      params={{ projectId: project.id }}
                    />
                  }
                >
                  <Settings2 />
                </IconButton>
                <IconButton
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`New document in ${project.name}`}
                  onClick={() => {
                    setCollapsedProjects((ids) =>
                      ids.filter((item) => item !== project.id),
                    );
                    void create(project.id);
                  }}
                >
                  <Plus />
                </IconButton>
              </div>
              {!collapsedProjects.includes(project.id) &&
                (projectIndex.data?.documents ?? [])
                  .filter((d) => d.projectId === project.id)
                  .map((d) => (
                    <DocumentMenu
                      key={d.id}
                      document={d}
                      aiAvailable={editingAvailable}
                      onDuplicate={setId}
                      beforeAction={async () => {
                        if (d.id === id) await flush();
                      }}
                      onError={setError}
                    >
                      <button
                        className={`document-item ${id === d.id ? 'selected' : ''}`}
                        onClick={() => {
                          setId(d.id);
                          if (mobile) setMobilePanel(null);
                        }}
                      >
                        <DocumentTagAccent
                          tags={projectIndex.data?.documentTags[d.id] ?? []}
                        />
                        <span>{d.title}</span>
                      </button>
                    </DocumentMenu>
                  ))}
            </div>
          ))}
        </ScrollArea>
        <div className="document-sidebar-footer">
          <ActionTooltip
            label="Global settings"
            description="Manage appearance, writing style, providers, tags, and properties."
          >
            <Link to="/settings" className="sidebar-settings-link">
              <Settings2 size={16} />
              <span>Settings</span>
            </Link>
          </ActionTooltip>
          <DropdownMenu>
            <ActionTooltip
              label="Archive"
              description="Browse archived documents and projects, or restore them."
            >
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Open archive"
                  />
                }
              >
                <Archive size={16} />
              </DropdownMenuTrigger>
            </ActionTooltip>
            <DropdownMenuContent side="top" align="end" className="min-w-48">
              <DropdownMenuItem
                onClick={() => {
                  setMobilePanel(null);
                  setArchiveOpen(true);
                }}
              >
                <Archive /> Archived documents
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  setMobilePanel(null);
                  setArchivedProjectsOpen(true);
                }}
              >
                <FolderArchive /> Archived projects
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </ResponsivePanel>
      <section className="writing-area">
        <header className="topbar">
          <div className="topbar-left">
            {(mobile || !left) && (
              <IconButton
                variant="ghost"
                size="icon-sm"
                aria-label="Show documents"
                onClick={() => setLeft(true)}
              >
                <PanelLeft />
              </IconButton>
            )}
            <span className="breadcrumb">
              {document
                ? projectIndex.data?.projects.find(
                    (p) => p.id === document.projectId,
                  )?.name
                : 'Select a project'}
            </span>
            <span className="breadcrumb-slash">/</span>
            <span className="breadcrumb-title">
              {document?.title ?? 'Schreibtisch'}
            </span>
          </div>
          <div className="topbar-actions">
            {(mobile || !left) && (
              <ActionTooltip
                label="Global settings"
                description="Manage appearance, footer counters, writing style, models, tags, and properties."
              >
                <Link
                  to="/settings"
                  className="topbar-settings"
                  aria-label="Settings"
                >
                  <Settings2 size={16} />
                </Link>
              </ActionTooltip>
            )}
            {!offline && (
              <span
                className={`save-status ${status === 'Saved' ? 'is-saved' : ''}`}
              >
                {document && status}
              </span>
            )}
            <DropdownMenu>
              <ActionTooltip
                label="Document actions"
                description="Export Markdown with images, browse history, move to a project, or archive this document."
              >
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Document actions"
                      disabled={!document}
                    />
                  }
                >
                  <MoreHorizontal />
                </DropdownMenuTrigger>
              </ActionTooltip>
              <DropdownMenuContent align="end" className="min-w-48">
                <DropdownMenuItem onClick={() => void exportDocument()}>
                  <Download />
                  Export Markdown
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => openDocumentSettings()}>
                  <Settings2 /> Document settings
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => openPane('History')}>
                  <History />
                  Version history
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Move to project</DropdownMenuLabel>
                  <DropdownMenuRadioGroup
                    value={document?.projectId}
                    onValueChange={(projectId) => {
                      if (typeof projectId === 'string')
                        void patch({ projectId });
                    }}
                  >
                    {activeProjects.map((project) => (
                      <DropdownMenuRadioItem
                        key={project.id}
                        value={project.id}
                      >
                        {project.name}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() =>
                    void run(async () => {
                      await flush();
                      await api(`/api/documents/${id}/archive`, okSchema, {
                        method: 'POST',
                        body: {},
                      });
                    })
                  }
                >
                  <Archive />
                  Archive document
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <IconButton
              variant="ghost"
              size="icon-sm"
              disabled={!document}
              aria-label="Enter Zen mode"
              description="Hide sidebars and controls and write in fullscreen."
              onClick={enterZen}
            >
              <Maximize />
            </IconButton>
            <IconButton
              variant="ghost"
              size="icon-sm"
              aria-label={
                right ? 'Hide context sidebar' : 'Show context sidebar'
              }
              description="Chat, notes, references, instructions, metadata, and document history."
              onClick={() => setRight((v) => !v)}
            >
              <PanelRight />
            </IconButton>
          </div>
        </header>
        <ApplicationNotice />
        {offline && (
          <div
            className="offline-banner"
            role="status"
            aria-live="polite"
            aria-atomic="true"
          >
            <WifiOff aria-hidden="true" size={20} />
            <div>
              <strong>Connection lost</strong>
              <p>
                You can keep writing. Your document edits will sync
                automatically when we reconnect.
              </p>
            </div>
          </div>
        )}
        {(error || projectIndex.error || detail.error) && (
          <div className="error-banner" role="alert">
            <span>
              {error || errorText(projectIndex.error ?? detail.error)}
            </span>
            <IconButton aria-label="Dismiss error" onClick={() => setError('')}>
              <X size={14} />
            </IconButton>
          </div>
        )}
        {document ? (
          <>
            <div className="document-title">
              <EditableTitle
                key={document.id}
                value={document.title}
                onSave={(value) => patch({ title: value })}
                documentId={document.id}
                aiAvailable={editingAvailable}
                flush={flush}
              />
              <TagPicker
                documentId={document.id}
                target={{ kind: 'document', id: document.id }}
              />
            </div>
            <Suspense fallback={<EditorSkeleton />}>
              <Editor
                key={`${document.id}:${document.generation}`}
                documentId={document.id}
                generation={document.generation}
                notes={document.notes}
                onNotesChanged={invalidate}
                onAnnotationOpen={() => {
                  if (zen) exitZen();
                }}
                onAddToChat={(passage) => {
                  setChatPassages((current) =>
                    [
                      ...current.filter((p) => p.id !== passage.id),
                      passage,
                    ].slice(-5),
                  );
                  setRight(true);
                  setTab('Chat');
                }}
                aiAvailable={editingAvailable}
                completionAvailable={
                  projectIndex.data?.aiCapabilities.completion ?? false
                }
                chatAvailable={aiAvailable}
                onSlash={() => {
                  setCommandSelection(
                    editor.current?.prepareCommand() ?? {
                      selection: false,
                      link: false,
                    },
                  );
                  setSlash(true);
                  setCommand(true);
                }}
                shortcuts={shortcuts}
                slashCommands={slashCommands.filter(
                  (item) =>
                    !item.disabled &&
                    // These act on selected text; the inline menu has only a cursor.
                    item.id !== 'link' &&
                    !selectionCommands.some((action) => action.id === item.id),
                )}
                onResources={setResourceIndex}
                onReady={(handle) => {
                  editor.current = handle;
                }}
                onStatus={setStatus}
                onConnectionChange={(connected) =>
                  setConnection({
                    documentId: document.id,
                    generation: document.generation,
                    connected,
                  })
                }
                onError={setError}
              />
            </Suspense>
          </>
        ) : loadingDocument ? (
          <EditorSkeleton title />
        ) : !projectIndex.error && !detail.error ? (
          <div className="empty-editor">
            <Feather size={32} />
            <h1>A place for your next document.</h1>
            <p>Start with a sentence. Come back when you're ready.</p>
            <Button onClick={() => void create()}>
              <Plus />
              {activeProjects.length ? 'New document' : 'New project'}
            </Button>
          </div>
        ) : null}
      </section>
      <ResponsivePanel
        resizable
        open={right && !zen}
        onOpenChange={setRight}
        side="right"
        label="Document context"
        className="context-sidebar"
      >
        <ContextNavigation
          tab={tab}
          onSelect={setTab}
          missingAlt={missingAlt}
          disabled={!document}
          onSettings={() => openDocumentSettings()}
          onKnowledge={openKnowledge}
        />
        {document && projectIndex.data ? (
          <Context
            key={document.id}
            document={document}
            projectIndex={projectIndex.data}
            tab={tab}
            resources={resources}
            onAddResource={addResource}
            onRevealResource={(path, image) => {
              if (mobile) setRight(false);
              requestAnimationFrame(() =>
                editor.current?.revealResource(path, image),
              );
            }}
            onExpandHistory={(versionId) => {
              setHistoryVersion(versionId);
              setHistory(true);
            }}
            onProposeChanges={(proposal) => {
              editor.current?.proposeChanges(proposal);
              if (mobile && proposal.scope === 'document') setRight(false);
            }}
            onHighlightText={(highlight) => {
              if (mobile) setRight(false);
              requestAnimationFrame(() =>
                editor.current?.highlightText(highlight),
              );
            }}
            onAttachNote={(noteId) =>
              void run(async () => {
                if (!editor.current)
                  throw new Error('Wait for the document to load.');
                await editor.current.attachNote(noteId);
              })
            }
            onRevealNote={(noteId) => editor.current?.revealNote(noteId)}
            passages={chatPassages.filter(
              (p) =>
                p.documentId === document.id &&
                p.generation === document.generation,
            )}
            setPassages={setChatPassages}
            getEditorContext={() => {
              const context = editor.current?.getChatContext();
              return context?.documentId === document.id &&
                context.generation === document.generation
                ? context
                : undefined;
            }}
            patch={patch}
            flush={flush}
            onError={setError}
            invalidate={invalidate}
          />
        ) : loadingDocument ? (
          <ContextSkeleton />
        ) : (
          <div className="pane-empty">
            Select a document to open its context.
          </div>
        )}
      </ResponsivePanel>
      {document && addingResource && (
        <AddResource
          key={document.id}
          document={document}
          kind={addingResource}
          atCursor={resourceAtCursor}
          onClose={() => setAddingResource(null)}
          invalidate={invalidate}
          onAdd={(resource) => {
            if (!editor.current)
              throw new Error('Wait for the document to connect.');
            editor.current.appendResource(resource, resourceAtCursor);
          }}
        />
      )}
      <ArchivedProjects
        open={archivedProjectsOpen}
        onClose={() => setArchivedProjectsOpen(false)}
      />
      <Dialog open={projectDialog} onOpenChange={setProjectDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New project</DialogTitle>
          </DialogHeader>
          <form
            className="pane-form"
            onSubmit={async (event) => {
              event.preventDefault();
              setProjectBusy(true);
              const success = await run(async () => {
                await api('/api/projects', projectSchema, {
                  method: 'POST',
                  body: { name: projectName },
                });
              });
              setProjectBusy(false);
              if (success) {
                setProjectDialog(false);
                setProjectName('');
              }
            }}
          >
            <input
              className="field"
              aria-label="Project name"
              placeholder="Project name"
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              required
              maxLength={100}
              disabled={projectBusy}
            />
            <Button type="submit" disabled={projectBusy || !projectName.trim()}>
              <FolderPlus />
              {projectBusy ? 'Creating…' : 'Create project'}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
      <ArchivedDocuments
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        run={run}
      />
      <CommandPalette
        open={command}
        onOpenChange={setCommand}
        commands={slash ? slashCommands : commands}
        showAll={slash}
        onDismiss={
          slash ? () => editor.current?.executeCommand('/') : undefined
        }
        shortcuts={shortcuts}
      />
      {documentAction === 'titles' && document && (
        <TitleAlternatives
          key={document.id}
          documentId={document.id}
          currentTitle={document.title}
          flush={flush}
          onClose={() => setDocumentAction(null)}
        />
      )}
      {documentAction === 'learn' && document && (
        <LearnWritingStyle
          key={document.id}
          documentId={document.id}
          title={document.title}
          onClose={() => setDocumentAction(null)}
        />
      )}
      <Dialog
        open={documentAction === 'delete'}
        onOpenChange={(open) => {
          if (!open) setDocumentAction(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete permanently?</DialogTitle>
          </DialogHeader>
          <p>
            “{document?.title}”, its versions, conversations, notes and images
            will be deleted. This cannot be undone.
          </p>
          <div className="dialog-actions">
            <Button variant="ghost" onClick={() => setDocumentAction(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() =>
                void run(async () => {
                  await flush();
                  await api(`/api/documents/${id}/archive`, okSchema, {
                    method: 'POST',
                  });
                  await api(`/api/documents/${id}`, okSchema, {
                    method: 'DELETE',
                  });
                  setDocumentAction(null);
                })
              }
            >
              Delete document
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      {document && (
        <VersionHistory
          key={document.id}
          open={history}
          initialVersionId={historyVersion}
          onClose={() => setHistory(false)}
          document={document}
          flush={flush}
        />
      )}
    </main>
  );
}
function EditableTitle({
  value,
  onSave,
  documentId,
  aiAvailable,
  flush,
}: {
  value: string;
  onSave: (value: string) => Promise<unknown>;
  documentId: string;
  aiAvailable: boolean;
  flush: () => Promise<void>;
}) {
  const [text, setText] = useState(value);
  const [editing, setEditing] = useState(false);
  const [suggestTitle, setSuggestTitle] = useState<string | null>(null);
  useEffect(() => {
    if (!editing) setText(value);
  }, [value, editing]);
  return (
    <>
      <div className="title-heading-row">
        <input
          aria-label="Document title"
          value={text}
          placeholder="Untitled"
          onFocus={() => setEditing(true)}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => {
            setEditing(false);
            if (text.trim() && text !== value) void onSave(text.trim());
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
        />
        <IconButton
          capability="ai"
          className="title-alternatives-button"
          variant="ghost"
          size="icon-sm"
          disabled={!aiAvailable}
          aria-label="Suggest alternative titles"
          title="Suggest alternative titles"
          description="Generate five title ideas using your document and writing style."
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setSuggestTitle(text)}
        >
          <WandSparkles />
        </IconButton>
      </div>
      {suggestTitle !== null && (
        <TitleAlternatives
          documentId={documentId}
          currentTitle={suggestTitle}
          flush={flush}
          onClose={() => setSuggestTitle(null)}
        />
      )}
    </>
  );
}
function Context({
  document,
  passages,
  setPassages,
  getEditorContext,
  projectIndex,
  tab,
  resources,
  onAddResource,
  onRevealResource,
  onExpandHistory,
  onAttachNote,
  onProposeChanges,
  onHighlightText,
  onRevealNote,
  patch,
  flush,
  onError,
  invalidate,
}: {
  document: Document;
  passages: ChatPassage[];
  setPassages: (passages: ChatPassage[]) => void;
  getEditorContext: () => ChatEditorContext | undefined;
  projectIndex: ProjectIndexData;
  tab: Tab;
  resources: DocumentResources | null;
  onAddResource: (kind: 'Links' | 'Images') => void;
  onRevealResource: (path: number[], image: boolean) => void;
  onExpandHistory: (versionId: string | null) => void;
  onAttachNote: (id: string) => void;
  onProposeChanges: (proposal: Proposal) => void;
  onHighlightText: (highlight: TextHighlight) => void;
  onRevealNote: (id: string) => void;
  patch: (
    patch: Record<string, unknown>,
    revision?: number,
  ) => Promise<unknown>;
  flush: () => Promise<void>;
  onError: (message: string) => void;
  invalidate: () => void;
}) {
  if (tab === 'Links' || tab === 'Images')
    return (
      <ResourcesPane
        kind={tab}
        resources={resources}
        onReveal={onRevealResource}
        onAdd={() => onAddResource(tab)}
      />
    );
  if (tab === 'History')
    return (
      <HistoryPane
        document={document}
        flush={flush}
        onExpand={onExpandHistory}
      />
    );
  if (tab === 'Chat')
    return (
      <Chat
        document={document}
        passages={passages}
        setPassages={setPassages}
        getEditorContext={getEditorContext}
        aiAvailable={projectIndex.aiAvailable}
        flush={flush}
        onError={onError}
        invalidate={invalidate}
        onProposeChanges={onProposeChanges}
        onHighlightText={onHighlightText}
      />
    );
  if (tab === 'Notes')
    return (
      <NotesPane
        key={document.id}
        documentId={document.id}
        notes={document.notes}
        onAttachNote={onAttachNote}
        onRevealNote={onRevealNote}
        invalidate={invalidate}
      />
    );
  if (tab === 'References')
    return (
      <ReferencesPane
        key={document.id}
        document={document}
        patch={patch}
        invalidate={invalidate}
      />
    );
  return null;
}
