import { z } from 'zod';

export const styleTargetSchema = z.discriminatedUnion('scope', [
  z.object({ scope: z.literal('global') }),
  z.object({ scope: z.literal('project'), id: z.string().min(1) }),
  z.object({ scope: z.literal('document'), id: z.string().min(1) }),
]);
export type StyleTarget = z.infer<typeof styleTargetSchema>;
export const styleContentSchema = z.object({
  specification: z.string().max(30000),
  summary: z.string().max(700),
});
export const writingStyleSchema = styleContentSchema.extend({
  revision: z.number().int().positive(),
});
export const learnedStyleSchema = writingStyleSchema.extend({
  projectId: z.string(),
  projectName: z.string(),
});
export function styleKey(target: StyleTarget) {
  return target.scope === 'global'
    ? 'writing-style:global'
    : `writing-style:${target.scope}:${target.id}`;
}
