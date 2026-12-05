import { useState } from 'react';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, X } from 'lucide-react';
import { api, documentDetailSchema, okSchema } from '../../../../lib/api';
import { useServerUpdates } from '../../../../lib/use-server-updates';
import { useCommandShortcuts } from '../../../../lib/use-command-shortcut';
import {
  CommandPalette,
  type AppCommand,
} from '../../../../components/command-palette';
import { ActionTooltip } from '../../../../components/action-tooltip';
import { TextSection } from '../../../../components/text-section';
import { WritingStyleSection } from '../../../../components/writing-style-section';
import { ScrollArea } from '../../../../components/ui/scroll-area';
import { Button } from '../../../../components/ui/button';
import { Skeleton } from '../../../../components/ui/skeleton';
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from '../../../../components/ui/tabs';
import { MetadataPane } from '../../../-components/metadata-pane';
import {
  documentSettingsSections,
  documentSettingsSectionSchema,
  documentSettingsSearchSchema,
  type DocumentSettingsSection,
} from '../../../../modules/settings/document-settings';

export const Route = createFileRoute('/documents/$documentId/settings/')({
  ssr: false,
  validateSearch: documentSettingsSearchSchema,
  component: DocumentSettingsPage,
  head: () => ({ meta: [{ title: 'Document settings · Schreibtisch' }] }),
});

function DocumentSettingsPage() {
  const { documentId } = Route.useParams();
  const { section } = Route.useSearch();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [command, setCommand] = useState(false);
  const [error, setError] = useState('');
  useServerUpdates();
  const query = useQuery({
    queryKey: ['document', documentId],
    queryFn: () => api(`/api/documents/${documentId}`, documentDetailSchema),
  });
  const document = query.data;
  const remember = () => {
    localStorage.setItem('schreibtisch.document', documentId);
  };
  const select = (section: DocumentSettingsSection) => {
    void navigate({
      to: '/documents/$documentId/settings',
      params: { documentId },
      search: { section },
      replace: true,
    });
  };
  const invalidate = () => {
    void client.invalidateQueries({ queryKey: ['document', documentId] });
  };
  const save = async (instructions: string, revision: number) => {
    setError('');
    try {
      await api(`/api/documents/${documentId}`, okSchema, {
        method: 'PATCH',
        body: { revision, patch: { instructions } },
      });
      await client.invalidateQueries({ queryKey: ['document', documentId] });
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : 'Could not save document instructions',
      );
      throw error;
    }
  };
  const commands: AppCommand[] = [
    {
      id: 'back-document',
      label: 'Back to document',
      group: 'Navigation',
      run: () => {
        remember();
        void navigate({ to: '/' });
      },
    },
    ...documentSettingsSections.map((item) => ({
      id: `document-settings-${item}`,
      label: `Document settings: ${item.toLowerCase()}`,
      group: 'Settings',
      run: () => select(item),
    })),
    {
      id: 'settings',
      label: 'Open global settings',
      group: 'Navigation',
      run: () => {
        void navigate({ to: '/settings' });
      },
    },
    ...(document
      ? [
          {
            id: 'project-settings',
            label: 'Open project settings',
            group: 'Navigation',
            run: () => {
              void navigate({
                to: '/projects/$projectId/settings',
                params: { projectId: document.projectId },
              });
            },
          },
        ]
      : []),
  ];
  const shortcuts = useCommandShortcuts(commands, () =>
    setCommand((value) => !value),
  );
  return (
    <main className="document-settings-page">
      <header className="document-settings-page-header">
        <div className="document-settings-page-navigation">
          <Link to="/" className="knowledge-back" onClick={remember}>
            <ArrowLeft size={16} />
            Back to document
          </Link>
          <ActionTooltip
            label="Close document settings"
            description="Return to this document. Unsaved instruction text is kept locally."
          >
            <Link
              to="/"
              onClick={remember}
              className="document-settings-close"
              aria-label="Close document settings"
            >
              <X size={18} />
            </Link>
          </ActionTooltip>
        </div>
        <h1>Document settings</h1>
        <p>{document?.title || 'Loading document…'}</p>
      </header>
      {query.isPending && (
        <div
          className="document-settings-loading"
          role="status"
          aria-label="Loading document settings"
        >
          <Skeleton className="h-9 w-72 max-w-full" />
          <Skeleton className="mt-6 h-48 w-full" />
        </div>
      )}
      {query.error && (
        <div className="pane-empty" role="alert">
          <p>{query.error.message}</p>
          <Button variant="secondary" onClick={() => void query.refetch()}>
            Retry
          </Button>
        </div>
      )}
      {document &&
        (document.archived ? (
          <p className="pane-empty">
            Restore this document before changing its settings.
          </p>
        ) : (
          <Tabs
            className="document-settings-tabs"
            value={section}
            onValueChange={(value) =>
              select(documentSettingsSectionSchema.parse(value))
            }
          >
            <TabsList aria-label="Document settings sections" variant="line">
              {documentSettingsSections.map((item) => (
                <TabsTrigger key={item} value={item}>
                  {item}
                </TabsTrigger>
              ))}
            </TabsList>
            <ScrollArea className="document-settings-page-body">
              {error && (
                <p role="alert" className="field-conflict">
                  {error}
                </p>
              )}
              <TabsContent value="Instructions" keepMounted>
                <TextSection
                  key={`instructions:${documentId}`}
                  label="Document AI instructions"
                  value={document.instructions}
                  revision={document.revision}
                  storageKey={`schreibtisch.buffer:${documentId}:instructions`}
                  generation={{
                    kind: 'instructions',
                    target: { scope: 'document', id: documentId },
                  }}
                  onSave={save}
                  hint="Guidance for this document. Document instructions override conflicting project and global instructions."
                />
                <p className="document-settings-inheritance">
                  Shared defaults live in{' '}
                  <Link to="/settings">global settings</Link> and{' '}
                  <Link
                    to="/projects/$projectId/settings"
                    params={{ projectId: document.projectId }}
                  >
                    project settings
                  </Link>
                  .
                </p>
              </TabsContent>
              <TabsContent value="Writing style" keepMounted>
                <WritingStyleSection
                  key={documentId}
                  target={{ scope: 'document', id: documentId }}
                />
              </TabsContent>
              <TabsContent value="Metadata" keepMounted>
                <MetadataPane
                  key={documentId}
                  document={document}
                  invalidate={invalidate}
                />
              </TabsContent>
            </ScrollArea>
          </Tabs>
        ))}
      <CommandPalette
        open={command}
        onOpenChange={setCommand}
        commands={commands}
        shortcuts={shortcuts}
      />
    </main>
  );
}
