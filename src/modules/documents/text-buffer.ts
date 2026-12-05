import { z } from 'zod';
export const textBufferSchema = z.object({
  text: z.string(),
  base: z.string(),
  revision: z.number().int(),
});
export type TextBuffer = z.infer<typeof textBufferSchema>;
export function reconcileTextBuffer(
  buffer: TextBuffer,
  value: string,
  revision: number,
): TextBuffer {
  return buffer.text === buffer.base
    ? { text: value, base: value, revision }
    : buffer;
}
