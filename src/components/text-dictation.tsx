import { useRef, type RefObject } from 'react';
import { VoiceInput } from './voice-input';

export function TextDictation({
  documentId,
  target,
  input,
  value,
  onChange,
  disabled,
  maxLength,
}: {
  documentId: string;
  target: 'chat' | 'note';
  input: RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  maxLength?: number;
}) {
  const insertion = useRef<{
    start: number;
    end: number;
    value: string;
  } | null>(null);
  return (
    <VoiceInput
      documentId={documentId}
      disabled={disabled}
      release={() => {
        insertion.current = null;
      }}
      capture={() => {
        if (!insertion.current)
          insertion.current = {
            start: input.current?.selectionStart ?? value.length,
            end: input.current?.selectionEnd ?? value.length,
            value,
          };
        const selected = insertion.current;
        return {
          target,
          before: selected.value.slice(
            Math.max(0, selected.start - 3000),
            selected.start,
          ),
          after: selected.value.slice(selected.end, selected.end + 1500),
        };
      }}
      insert={(text) => {
        const selected = insertion.current;
        if (!selected || value !== selected.value)
          throw new Error(
            'This text changed while recording. Copy the transcript before closing and insert it where you want.',
          );
        const next =
          value.slice(0, selected.start) + text + value.slice(selected.end);
        if (maxLength && next.length > maxLength)
          throw new Error(
            'This transcript exceeds the field limit. Shorten it before inserting.',
          );
        onChange(next);
        requestAnimationFrame(() => {
          input.current?.focus();
          input.current?.setSelectionRange(
            selected.start + text.length,
            selected.start + text.length,
          );
        });
      }}
    />
  );
}
