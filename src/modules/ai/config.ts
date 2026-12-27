import { z } from 'zod';
export const taskNames = [
  'chat',
  'chatTitle',
  'completion',
  'editing',
  'image',
  'transcription',
  'voiceRefinement',
  'distillation',
] as const;
export type AITask = (typeof taskNames)[number];
export const taskLabels: Record<AITask, string> = {
  chat: 'Side chat',
  chatTitle: 'Chat titles (lightweight model)',
  completion: 'Autocomplete',
  editing: 'Rewriting and alternatives',
  image: 'Image generation',
  transcription: 'Voice transcription',
  voiceRefinement: 'Voice refinement',
  distillation: 'Document knowledge',
};
export const providerSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
  name: z.string().trim().min(1).max(100),
  protocol: z.enum(['responses', 'chat', 'anthropic']),
  baseURL: z.url().refine((value) => {
    const url = new URL(value);
    return (
      ['https:', 'http:'].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    );
  }, 'Use an HTTP(S) API base URL without credentials or query parameters'),
});
export const assignmentSchema = z.object({
  providerId: z.string().max(80),
  model: z.string().trim().max(200),
  disabled: z.boolean().optional(),
});
export const aiConfigurationSchema = z.object({
  providers: z.array(providerSchema).max(20),
  tasks: z.object({
    chat: assignmentSchema,
    chatTitle: assignmentSchema.default({ providerId: '', model: '' }),
    completion: assignmentSchema,
    editing: assignmentSchema,
    image: assignmentSchema,
    transcription: assignmentSchema,
    voiceRefinement: assignmentSchema,
    distillation: assignmentSchema,
  }),
  refineVoice: z.boolean(),
  automaticKnowledge: z.boolean(),
});
export type AIConfiguration = z.infer<typeof aiConfigurationSchema>;
export const writingTasks = [
  'chatTitle',
  'completion',
  'editing',
  'voiceRefinement',
  'distillation',
] as const satisfies readonly AITask[];
export function taskAssignment(config: AIConfiguration, task: AITask) {
  const assignment = config.tasks[task];
  if (assignment.disabled) return { providerId: '', model: '' };
  if (
    !assignment.providerId &&
    writingTasks.some((writingTask) => writingTask === task)
  )
    return config.tasks.chat.disabled
      ? { providerId: '', model: '' }
      : config.tasks.chat;
  return assignment;
}
export const publicAIConfigurationSchema = z.object({
  value: aiConfigurationSchema,
  revision: z.number().int().positive(),
  credentials: z.record(z.string(), z.boolean()),
});
export const saveAIConfigurationSchema = z.object({
  value: aiConfigurationSchema,
  revision: z.number().int().positive(),
  keys: z.record(z.string(), z.string().max(2000)).default({}),
});
