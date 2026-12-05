import { useEffect, useRef } from 'react';
import { useEditorRef } from 'platejs/react';
import { VoiceInput } from '../../components/voice-input';

export function EditorDictation({
  documentId,
  disabled,
}: {
  documentId: string;
  disabled: boolean;
}) {
  const editor = useEditorRef();
  const target = useRef<{
    range: ReturnType<typeof editor.api.rangeRef>;
    text: string;
  } | null>(null);
  const release = () => {
    target.current?.range.unref();
    target.current = null;
  };
  useEffect(() => release, [editor]);
  return (
    <VoiceInput
      documentId={documentId}
      disabled={disabled}
      release={release}
      capture={() => {
        if (!target.current) {
          const range =
            editor.selection ?? editor.api.range(editor.api.end([])!);
          if (!range)
            throw new Error(
              'Place the cursor in the document before recording.',
            );
          target.current = {
            range: editor.api.rangeRef(range, { affinity: 'inward' }),
            text: editor.api.string(range),
          };
        }
        const range = target.current.range.current;
        if (!range) throw new Error('The insertion point was removed.');
        const edges = editor.api.edges(range);
        if (!edges) throw new Error('The insertion point was removed.');
        const [start, end] = edges;
        const first = editor.api.start([]);
        const last = editor.api.end([]);
        return {
          target: 'document',
          before: first
            ? editor.api.string({ anchor: first, focus: start }).slice(-3000)
            : '',
          after: last
            ? editor.api.string({ anchor: end, focus: last }).slice(0, 1500)
            : '',
        };
      }}
      insert={(text) => {
        const range = target.current?.range.current;
        if (!range || editor.api.string(range) !== target.current?.text)
          throw new Error(
            'The selected passage changed. Copy the transcript and choose a new insertion point.',
          );
        editor.tf.select(range);
        editor.tf.withoutNormalizing(() => {
          text.split(/\r?\n/).forEach((line, index) => {
            if (index) editor.tf.insertBreak();
            editor.tf.insertText(line);
          });
        });
        editor.tf.focus();
      }}
    />
  );
}
