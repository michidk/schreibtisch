import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ArchiveRestore, Settings2 } from 'lucide-react';
import { api, projectIndexSchema, okSchema } from '../../lib/api';
import { IconButton } from '../../components/icon-button';
import { ActionTooltip } from '../../components/action-tooltip';
import { ScrollArea } from '../../components/ui/scroll-area';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';

export function ArchivedProjects({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['project-index'],
    queryFn: () => api('/api/project-index', projectIndexSchema),
    enabled: open,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const archived = query.data?.projects.filter((project) => project.archived);
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Archived projects</DialogTitle>
        </DialogHeader>
        <p className="pane-hint">
          Restore a project to return its active documents to the sidebar.
        </p>
        {(error || query.error) && (
          <p role="alert" className="field-conflict">
            {error || query.error?.message}
          </p>
        )}
        {query.isPending && <p>Loading projects…</p>}
        {archived?.length === 0 && (
          <p className="pane-hint">No archived projects.</p>
        )}
        <ScrollArea className="version-list">
          {archived?.map((project) => (
            <div key={project.id}>
              <div>
                <strong>{project.name}</strong>
                <p className="pane-hint">
                  {project.documentCount}{' '}
                  {project.documentCount === 1 ? 'document' : 'documents'}
                </p>
              </div>
              <div className="archive-actions">
                <ActionTooltip
                  label="Project settings"
                  description="Rename this archived project, manage its settings, or delete it if empty."
                >
                  <Link
                    to="/projects/$projectId/settings"
                    params={{ projectId: project.id }}
                    aria-label={`Settings for ${project.name}`}
                  >
                    <Settings2 size={15} />
                  </Link>
                </ActionTooltip>
                <IconButton
                  aria-label={`Restore ${project.name}`}
                  description="Return this project and its active documents to the sidebar."
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    setError('');
                    try {
                      await api(
                        `/api/projects/${project.id}/unarchive`,
                        okSchema,
                        {
                          method: 'POST',
                          body: { revision: project.revision },
                        },
                      );
                      await client.invalidateQueries();
                    } catch (error) {
                      setError(
                        error instanceof Error
                          ? error.message
                          : 'Could not restore project',
                      );
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  <ArchiveRestore />
                </IconButton>
              </div>
            </div>
          ))}
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}
