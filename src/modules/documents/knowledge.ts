import { z } from 'zod';
export const termSchema = z.object({
  id: z.string().max(80),
  term: z.string().trim().min(1).max(150),
  definition: z.string().max(1500),
  aliases: z.array(z.string().max(150)).max(12),
  source: z.enum(['user', 'detected']),
});
export const distilledKnowledgeSchema = z.object({
  summary: z.string().max(6000),
  terms: z
    .array(
      z.object({
        term: z.string().min(1).max(150),
        definition: z.string().max(1500),
        aliases: z.array(z.string().max(150)).max(12),
      }),
    )
    .max(50),
});
export const knowledgeSchema = z.object({
  summary: z.string().max(6000),
  terms: z.array(termSchema).max(100),
  dismissedTerms: z.array(z.string().max(150)).max(200),
  fingerprint: z.string(),
  sourceLength: z.number(),
  updatedAt: z.number().nullable(),
  revision: z.number().int().positive(),
  status: z.enum(['idle', 'running', 'failed']),
  error: z.string(),
  stale: z.boolean().optional(),
});
export type DocumentKnowledge = z.infer<typeof knowledgeSchema>;
export const emptyKnowledge = (): DocumentKnowledge => ({
  summary: '',
  terms: [],
  dismissedTerms: [],
  fingerprint: '',
  sourceLength: 0,
  updatedAt: null,
  revision: 1,
  status: 'idle',
  error: '',
});
export function mergeTerms(
  current: DocumentKnowledge,
  detected: z.infer<typeof distilledKnowledgeSchema>['terms'],
) {
  const terms = [...current.terms];
  const known = new Set([
    ...terms.map((term) => term.term.toLowerCase()),
    ...current.dismissedTerms,
  ]);
  for (const term of detected) {
    const key = term.term.trim().toLowerCase();
    if (!known.has(key) && terms.length < 100) {
      terms.push({ ...term, id: crypto.randomUUID(), source: 'detected' });
      known.add(key);
    }
  }
  return terms;
}
