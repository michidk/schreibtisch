import { documentTagsQuery } from '../modules/tags/queries';
import { ActionTooltip } from './action-tooltip';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Tag as TagIcon, Plus, Check } from 'lucide-react';
import { api, okSchema } from '../lib/api';
import { type TagTarget, type Tag } from '../modules/tags/schema';
import { Button } from './ui/button';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuGroup,
} from './ui/dropdown-menu';

export function TagBadge({ tag }: { tag: Tag }) {
  return (
    <span
      className="tag-badge"
      style={{ borderColor: tag.color, backgroundColor: `${tag.color}22` }}
      title={tag.description || tag.name}
    >
      <span className="tag-dot" style={{ backgroundColor: tag.color }} />
      {tag.name}
    </span>
  );
}
export function TagPicker({
  documentId,
  target,
  staged,
  disabled = false,
}: {
  documentId: string;
  target: TagTarget;
  staged?: { ids: string[]; onChange: (ids: string[]) => void };
  disabled?: boolean;
}) {
  const client = useQueryClient();
  const query = useQuery(documentTagsQuery(documentId));
  const availableTags = query.data?.tags.filter((tag) =>
    tag.allowedKinds.includes(target.kind),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const applied = new Set(
    staged?.ids ??
      query.data?.assignments
        .filter((item) => item.kind === target.kind && item.id === target.id)
        .map((item) => item.tagId),
  );
  return (
    <div className="tag-picker" contentEditable={false}>
      {availableTags
        ?.filter((tag) => applied.has(tag.id))
        .map((tag) => (
          <TagBadge key={tag.id} tag={tag} />
        ))}
      <DropdownMenu>
        <ActionTooltip
          label="Manage tags"
          description="Apply or remove global and project tags for this item."
        >
          <DropdownMenuTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="tag-picker-trigger"
                disabled={disabled}
                aria-label={`Manage ${target.kind} tags`}
              />
            }
          >
            <TagIcon />
            <Plus className="tag-picker-plus" />
          </DropdownMenuTrigger>
        </ActionTooltip>
        <DropdownMenuContent align="start">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Tags</DropdownMenuLabel>
            {query.isPending && (
              <p
                className="px-1.5 py-1 text-xs text-muted-foreground"
                role="status"
              >
                Loading tags…
              </p>
            )}
            {query.error && (
              <p
                className="px-1.5 py-1 text-xs text-muted-foreground"
                role="alert"
              >
                Could not load tags
              </p>
            )}
            {availableTags?.length === 0 && (
              <p className="px-1.5 py-1 text-xs text-muted-foreground">
                No tags enabled for this item. Update global or project tags.
              </p>
            )}
            {availableTags?.map((tag) => (
              <DropdownMenuItem
                key={tag.id}
                disabled={busy || disabled}
                onClick={async () => {
                  if (staged) {
                    staged.onChange(
                      applied.has(tag.id)
                        ? staged.ids.filter((id) => id !== tag.id)
                        : [...staged.ids, tag.id],
                    );
                    return;
                  }
                  setBusy(true);
                  setError('');
                  try {
                    await api(`/api/documents/${documentId}/tags`, okSchema, {
                      method: 'PUT',
                      body: {
                        target,
                        tagId: tag.id,
                        applied: !applied.has(tag.id),
                      },
                    });
                    await client.invalidateQueries({
                      queryKey: ['tags', documentId],
                    });
                  } catch (error) {
                    setError(
                      error instanceof Error
                        ? error.message
                        : 'Could not change tags',
                    );
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <span
                  className="tag-dot"
                  style={{ backgroundColor: tag.color }}
                />
                <span title={tag.description}>{tag.name}</span>
                {applied.has(tag.id) && <Check size={14} />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {error && (
        <span role="alert" className="field-conflict">
          {error}
        </span>
      )}
    </div>
  );
}
