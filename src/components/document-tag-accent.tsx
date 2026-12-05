import type { TagSummary } from '../modules/tags/schema';

export function DocumentTagAccent({ tags }: { tags: TagSummary[] }) {
  if (!tags.length) return null;
  return (
    <span
      className="document-tag-accent"
      role="img"
      aria-label={`Tags: ${tags.map((tag) => tag.name).join(', ')}`}
    >
      {tags.map((tag) => (
        <span
          key={tag.id}
          className="document-tag-accent-band"
          style={{ backgroundColor: tag.color }}
        />
      ))}
    </span>
  );
}
