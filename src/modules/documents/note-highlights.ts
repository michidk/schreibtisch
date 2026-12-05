import type { z } from 'zod';
import type { documentTagsSchema } from '../tags/schema';

export function noteHighlightColors(
  data: z.infer<typeof documentTagsSchema> | undefined,
) {
  const tags = new Map(data?.tags.map((tag) => [tag.id, tag]));
  const notes = new Map<string, Set<string>>();
  for (const assignment of data?.assignments ?? []) {
    if (assignment.kind !== 'note' || !tags.has(assignment.tagId)) continue;
    const ids = notes.get(assignment.id) ?? new Set<string>();
    ids.add(assignment.tagId);
    notes.set(assignment.id, ids);
  }
  return new Map(
    [...notes].map(([id, ids]) => [
      id,
      [...ids]
        .flatMap((tagId) => {
          const tag = tags.get(tagId);
          return tag ? [tag] : [];
        })
        .sort(
          (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
        )
        .map((tag) => tag.color),
    ]),
  );
}

export function noteHighlightBackground(colors: string[]) {
  if (!colors.length) return undefined;
  const stops = colors.map(
    (color, index) =>
      `${color}33 ${(index * 100) / colors.length}% ${((index + 1) * 100) / colors.length}%`,
  );
  return `linear-gradient(to bottom, ${stops.join(', ')})`;
}
