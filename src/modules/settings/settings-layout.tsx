import { useMobileLayout } from '../../lib/use-mobile-layout';
import { ResponsivePanel } from '../../components/responsive-panel';
import { IconButton } from '../../components/icon-button';
import { ScrollArea } from '../../components/ui/scroll-area';
import { useServerUpdates } from '../../lib/use-server-updates';
import { useCommandShortcuts } from '../../lib/use-command-shortcut';
import {
  CommandPalette,
  type AppCommand,
} from '../../components/command-palette';
import { useTheme } from 'next-themes';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Plus, Settings2, Folder, Menu } from 'lucide-react';
import {
  api,
  projectIndexSchema,
  projectSchema,
  listDocumentSchema,
} from '../../lib/api';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';

export function SettingsLayout({
  title,
  projectId,
  children,
}: {
  title: string;
  projectId?: string;
  children: ReactNode;
}) {
  const client = useQueryClient();
  const { setTheme } = useTheme();
  const [command, setCommand] = useState(false);
  const [navigationOpen, setNavigationOpen] = useState(false);
  const navigate = useNavigate();
  const projectIndex = useQuery({
    queryKey: ['project-index'],
    queryFn: () => api('/api/project-index', projectIndexSchema),
  });
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  useServerUpdates();
  const commands: AppCommand[] = [
    {
      id: 'writing',
      label: 'Back to writing',
      group: 'Navigation',
      run: () => void navigate({ to: '/' }),
    },
    {
      id: 'settings',
      label: 'Global settings',
      group: 'Settings',
      run: () => void navigate({ to: '/settings' }),
    },
    {
      id: 'new-project',
      label: 'Create a new project',
      group: 'Projects',
      run: () =>
        setTimeout(
          () => document.getElementById('new-project-name')?.focus(),
          0,
        ),
    },
    ...['light', 'dark', 'system'].map((theme) => ({
      id: `theme-${theme}`,
      label: `Use ${theme} theme`,
      group: 'Settings',
      run: () => setTheme(theme),
    })),
    ...(
      projectIndex.data?.projects.filter((project) => !project.archived) ?? []
    ).flatMap<AppCommand>((project) => [
      {
        id: `project-${project.id}`,
        label: 'Project settings',
        subject: project.name,
        group: 'Projects',
        run: () =>
          void navigate({
            to: '/projects/$projectId/settings',
            params: { projectId: project.id },
          }),
      },
      {
        id: `new-${project.id}`,
        label: 'New document in',
        subject: project.name,
        group: 'Projects',
        run: () => {
          void api('/api/documents', listDocumentSchema, {
            method: 'POST',
            body: { projectId: project.id },
          })
            .then(async (created) => {
              localStorage.setItem('schreibtisch.document', created.id);
              await client.invalidateQueries();
              await navigate({ to: '/' });
            })
            .catch((error) =>
              setError(
                error instanceof Error
                  ? error.message
                  : 'Could not create document',
              ),
            );
        },
      },
    ]),
    ...(projectIndex.data?.documents ?? []).map((item) => ({
      id: `document-${item.id}`,
      label: item.title,
      group: 'Switch document',
      run: () => {
        localStorage.setItem('schreibtisch.document', item.id);
        void navigate({ to: '/' });
      },
    })),
  ];
  const shortcuts = useCommandShortcuts(commands, () =>
    setCommand((value) => !value),
  );
  return (
    <main className="settings-layout">
      <CommandPalette
        open={command}
        onOpenChange={setCommand}
        commands={commands}
        shortcuts={shortcuts}
      />
      <header className="settings-mobile-header">
        <Link to="/" aria-label="Back to writing">
          <ArrowLeft size={20} />
        </Link>
        <span>Settings</span>
        <IconButton
          aria-label="Open settings navigation"
          onClick={() => setNavigationOpen(true)}
        >
          <Menu />
        </IconButton>
      </header>
      <ResponsiveSettingsNavigation
        open={navigationOpen}
        onOpenChange={setNavigationOpen}
      >
        <ScrollArea
          className="settings-navigation"
          render={<nav />}
          onClick={(event) => {
            if (
              event.target instanceof HTMLElement &&
              event.target.closest('a')
            )
              setNavigationOpen(false);
          }}
        >
          <Link to="/" className="settings-back">
            <ArrowLeft size={16} />
            Back to writing
          </Link>
          <h2>Settings</h2>
          <Link
            to="/settings"
            className={`settings-nav-link ${!projectId ? 'active' : ''}`}
          >
            <Settings2 size={16} />
            Global settings
          </Link>
          <div className="settings-project-label">Projects</div>
          {projectIndex.data?.projects
            .filter((project) => !project.archived)
            .map((project) => (
              <Link
                key={project.id}
                to="/projects/$projectId/settings"
                params={{ projectId: project.id }}
                className={`settings-nav-link ${projectId === project.id ? 'active' : ''}`}
              >
                <Folder size={16} />
                <span>{project.name}</span>
              </Link>
            ))}
          {projectIndex.data?.projects.some((project) => project.archived) && (
            <>
              <div className="settings-project-label">Archived projects</div>
              {projectIndex.data.projects
                .filter((project) => project.archived)
                .map((project) => (
                  <Link
                    key={project.id}
                    to="/projects/$projectId/settings"
                    params={{ projectId: project.id }}
                    className={`settings-nav-link ${projectId === project.id ? 'active' : ''}`}
                  >
                    <Folder size={16} />
                    <span>{project.name}</span>
                  </Link>
                ))}
            </>
          )}
          <form
            className="settings-new-project"
            onSubmit={async (event) => {
              event.preventDefault();
              setCreating(true);
              setError('');
              try {
                const project = await api('/api/projects', projectSchema, {
                  method: 'POST',
                  body: { name },
                });
                await client.invalidateQueries({ queryKey: ['project-index'] });
                setName('');
                await navigate({
                  to: '/projects/$projectId/settings',
                  params: { projectId: project.id },
                });
                setNavigationOpen(false);
              } catch (e) {
                setError(
                  e instanceof Error ? e.message : 'Could not create project',
                );
              } finally {
                setCreating(false);
              }
            }}
          >
            <label htmlFor="new-project-name">New project</label>
            <Input
              id="new-project-name"
              placeholder="Project name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={100}
              required
              disabled={creating}
            />
            <Button
              type="submit"
              size="sm"
              variant="secondary"
              disabled={creating || !name.trim()}
            >
              <Plus />
              {creating ? 'Creating…' : 'Create project'}
            </Button>
          </form>
          {(error || projectIndex.error) && (
            <p role="alert" className="field-conflict">
              {error || projectIndex.error?.message}
            </p>
          )}
        </ScrollArea>
      </ResponsiveSettingsNavigation>
      <ScrollArea
        className="settings-content"
        contentClassName="settings-content-body"
        render={<section />}
      >
        <header>
          <h1>{title}</h1>
        </header>
        {children}
      </ScrollArea>
    </main>
  );
}

function ResponsiveSettingsNavigation({
  open,
  onOpenChange,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  const mobile = useMobileLayout();
  return (
    <ResponsivePanel
      open={mobile ? open : true}
      onOpenChange={onOpenChange}
      side="left"
      label="Settings navigation"
      className="settings-navigation-panel"
    >
      {children}
    </ResponsivePanel>
  );
}
