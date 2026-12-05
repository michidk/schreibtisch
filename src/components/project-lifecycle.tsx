import { useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Archive, ArchiveRestore, Trash2 } from 'lucide-react';
import { api, okSchema, type ProjectIndex } from '../lib/api';
import { ActionTooltip } from './action-tooltip';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './ui/dialog';

export function ProjectLifecycle({
  project,
}: {
  project: ProjectIndex['projects'][number];
}) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [confirm, setConfirm] = useState<'archive' | 'delete' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const act = async (action: 'archive' | 'unarchive' | 'delete') => {
    setBusy(true);
    setError('');
    try {
      await api(
        `/api/projects/${project.id}${action === 'delete' ? '' : `/${action}`}`,
        okSchema,
        {
          method: action === 'delete' ? 'DELETE' : 'POST',
          body: { revision: project.revision },
        },
      );
      setConfirm(null);
      await client.invalidateQueries();
      if (action !== 'unarchive') await navigate({ to: '/' });
    } catch (error) {
      setError(
        error instanceof Error ? error.message : 'Could not update project',
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="settings-section project-lifecycle">
      <h2>{project.archived ? 'Archived project' : 'Manage project'}</h2>
      <p>
        {project.documentCount}{' '}
        {project.documentCount === 1 ? 'document' : 'documents'}, including
        archived documents.
        {project.archived
          ? ' Restore this project to continue writing.'
          : ' Archiving hides the project and its documents while keeping their contents, history, and settings.'}
      </p>
      {error && (
        <p role="alert" className="field-conflict">
          {error}
        </p>
      )}
      <div className="project-lifecycle-actions">
        <ActionTooltip
          label={project.archived ? 'Restore project' : 'Archive project'}
          description={
            project.archived
              ? 'Return this project and its active documents to the sidebar.'
              : 'Keep all documents and settings while hiding this project. You can restore it later.'
          }
        >
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() =>
              project.archived ? void act('unarchive') : setConfirm('archive')
            }
          >
            {project.archived ? <ArchiveRestore /> : <Archive />}
            {project.archived ? 'Restore project' : 'Archive project'}
          </Button>
        </ActionTooltip>
        <ActionTooltip
          label="Delete empty project"
          description="Permanently remove this empty project and its project-specific tags and settings."
        >
          <Button
            size="sm"
            variant="destructive"
            disabled={busy || project.documentCount > 0}
            onClick={() => setConfirm('delete')}
          >
            <Trash2 />
            Delete project
          </Button>
        </ActionTooltip>
      </div>
      {project.documentCount > 0 && (
        <p className="pane-hint">
          Only empty projects can be deleted. Move or delete all documents
          first, or archive the project.
        </p>
      )}
      <Dialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setConfirm(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {confirm === 'delete' ? 'Delete project?' : 'Archive project?'}
            </DialogTitle>
          </DialogHeader>
          <p>
            {confirm === 'delete'
              ? `Permanently delete “${project.name}” and its project-specific tags and settings? This cannot be undone.`
              : `Hide “${project.name}” and its documents? All writing and history will be kept. Restore it from Archived projects.`}
          </p>
          {error && (
            <p role="alert" className="field-conflict">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => setConfirm(null)}
            >
              Cancel
            </Button>
            <Button
              variant={confirm === 'delete' ? 'destructive' : 'secondary'}
              disabled={busy}
              onClick={() => confirm && void act(confirm)}
            >
              {busy
                ? 'Working…'
                : confirm === 'delete'
                  ? 'Delete project'
                  : 'Archive project'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
