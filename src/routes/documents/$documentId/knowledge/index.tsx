import { useState } from 'react';
import { CommandPalette } from '../../../../components/command-palette';
import { useCommandShortcut } from '../../../../lib/use-command-shortcut';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { api, documentDetailSchema, okSchema } from '../../../../lib/api';
import { useServerUpdates } from '../../../../lib/use-server-updates';
import { ActionTooltip } from '../../../../components/action-tooltip';
import { Button } from '../../../../components/ui/button';
import { KnowledgePane } from './-components/knowledge-pane';

export const Route = createFileRoute('/documents/$documentId/knowledge/')({
  ssr: false,
  component: DocumentKnowledgePage,
  head: () => ({ meta: [{ title: 'Knowledge & terms · Schreibtisch' }] }),
});

function DocumentKnowledgePage() {
  const { documentId } = Route.useParams();
  useServerUpdates();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [command, setCommand] = useState(false);
  const [error, setError] = useState('');
  useCommandShortcut(() => setCommand((value) => !value));
  const rememberDocument = () => {
    try {
      localStorage.setItem('schreibtisch.document', documentId);
    } catch {}
  };
  const query = useQuery({
    queryKey: ['document', documentId],
    queryFn: () => api(`/api/documents/${documentId}`, documentDetailSchema),
  });
  return (
    <main className="document-knowledge-page">
      <header className="document-knowledge-header">
        <ActionTooltip
          label="Back to document"
          description="Return to the editor for this document."
        >
          <Link
            to="/"
            className="knowledge-back"
            onClick={() => {
              try {
                localStorage.setItem('schreibtisch.document', documentId);
              } catch {}
            }}
          >
            <ArrowLeft size={16} />
            <span>Back to document</span>
          </Link>
        </ActionTooltip>
        <h1>{query.data?.title || 'Document knowledge'}</h1>
      </header>
      {error && (
        <p role="alert" className="field-conflict">
          {error}
        </p>
      )}
      {query.isPending && (
        <p className="pane-empty" role="status">
          Loading document…
        </p>
      )}
      {query.error && (
        <div className="pane-empty" role="alert">
          <p>{query.error.message}</p>
          <Button variant="secondary" onClick={() => void query.refetch()}>
            Retry
          </Button>
        </div>
      )}
      {query.data &&
        (query.data.archived ? (
          <p className="pane-empty">
            Restore this document before editing its knowledge.
          </p>
        ) : (
          <KnowledgePane key={documentId} documentId={documentId} />
        ))}
      <CommandPalette
        open={command}
        onOpenChange={setCommand}
        commands={[
          {
            id: 'back-document',
            label: 'Back to document',
            group: 'Navigation',
            run: () => {
              rememberDocument();
              void navigate({ to: '/' });
            },
          },
          {
            id: 'global-settings',
            label: 'Open global settings',
            group: 'Navigation',
            run: () => {
              void navigate({ to: '/settings' });
            },
          },
          {
            id: 'refresh-knowledge',
            label: 'Refresh document knowledge',
            group: 'Knowledge',
            disabled: !query.data || query.data.archived,
            run: () => {
              setError('');
              void api(`/api/documents/${documentId}/knowledge`, okSchema, {
                method: 'POST',
                body: {},
              })
                .then(() =>
                  client.invalidateQueries({
                    queryKey: ['knowledge', documentId],
                  }),
                )
                .catch((error) =>
                  setError(
                    error instanceof Error
                      ? error.message
                      : 'Could not refresh knowledge',
                  ),
                );
            },
          },
        ]}
      />
    </main>
  );
}
