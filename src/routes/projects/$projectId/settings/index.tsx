import { ProjectLifecycle } from '../../../../components/project-lifecycle';
import { PropertySettings } from '../../../../components/property-settings';
import { TagSettings } from '../../../../components/tag-settings';
import { WritingStyleSection } from '../../../../components/writing-style-section';
import { useState } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, projectIndexSchema, okSchema } from '../../../../lib/api';
import { SettingsLayout } from '../../../../modules/settings/settings-layout';
import { TextSection } from '../../../../components/text-section';

export const Route = createFileRoute('/projects/$projectId/settings/')({
  ssr: false,
  component: ProjectSettings,
});
function ProjectSettings() {
  const { projectId } = Route.useParams();
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['project-index'],
    queryFn: () => api('/api/project-index', projectIndexSchema),
  });
  const project = query.data?.projects.find((item) => item.id === projectId);
  const [error, setError] = useState('');
  const save = async (
    patch: { name?: string; instructions?: string },
    revision: number,
  ) => {
    try {
      await api(`/api/projects/${projectId}`, okSchema, {
        method: 'PATCH',
        body: { ...patch, revision },
      });
      setError('');
      void client.invalidateQueries();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save project');
      throw e;
    }
  };
  return (
    <SettingsLayout title="Project settings" projectId={projectId}>
      {(error || query.error) && (
        <p role="alert" className="field-conflict">
          {error || query.error?.message}
        </p>
      )}
      {query.isPending ? (
        <p>Loading project…</p>
      ) : project ? (
        <>
          <TextSection
            key={`name:${project.id}`}
            label="Project name"
            value={project.name}
            revision={project.revision}
            storageKey={`schreibtisch.buffer:project-name:${project.id}`}
            singleLine
            maxLength={100}
            onSave={(name, revision) => save({ name }, revision)}
          />
          <TextSection
            key={project.id}
            label="Project AI instructions"
            generation={{
              kind: 'instructions',
              target: { scope: 'project', id: project.id },
            }}
            value={project.instructions}
            revision={project.revision}
            storageKey={`schreibtisch.buffer:project:${project.id}`}
            onSave={(instructions, revision) =>
              save({ instructions }, revision)
            }
            hint="Audience, research preferences, and goals shared by this project’s documents. Set your writing style separately below."
          />
          <WritingStyleSection target={{ scope: 'project', id: project.id }} />
          <TagSettings projectId={project.id} />
          <PropertySettings projectId={project.id} />
          <ProjectLifecycle project={project} />
          <p className="settings-provider-status">
            {query.data?.documents.filter(
              (document) => document.projectId === projectId,
            ).length ?? 0}{' '}
            active documents in this project.
          </p>
        </>
      ) : (
        <p>Project not found.</p>
      )}
    </SettingsLayout>
  );
}
