import { queryOptions } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { documentTagsSchema } from './schema';

export function documentTagsQuery(documentId: string) {
  return queryOptions({
    queryKey: ['tags', documentId],
    staleTime: 30_000,
    queryFn: () => api(`/api/documents/${documentId}/tags`, documentTagsSchema),
  });
}
