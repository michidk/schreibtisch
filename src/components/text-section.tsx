import { InstructionGenerator } from './instruction-generator';
import type { InstructionGenerationTarget } from '../modules/settings/instruction-generation';
import { MarkdownEditor } from './markdown';
import { useEffect, useState } from 'react';
import {
  textBufferSchema,
  reconcileTextBuffer,
} from '../modules/documents/text-buffer';
import { Button } from './ui/button';

export function TextSection({
  label,
  value,
  revision,
  storageKey,
  onSave,
  hint,
  singleLine = false,
  maxLength = 30000,
  generation,
}: {
  generation?: InstructionGenerationTarget;
  label: string;
  value: string;
  revision: number;
  storageKey: string;
  onSave: (value: string, revision: number) => Promise<unknown>;
  hint?: string;
  singleLine?: boolean;
  maxLength?: number;
}) {
  const [buffer, setBuffer] = useState(() => {
    try {
      const saved = textBufferSchema.safeParse(
        JSON.parse(localStorage.getItem(storageKey) ?? 'null'),
      );
      if (saved.success)
        return reconcileTextBuffer(saved.data, value, revision);
    } catch {}
    return { text: value, base: value, revision };
  });
  const [busy, setBusy] = useState(false);
  const dirty = buffer.text !== buffer.base;
  useEffect(() => {
    setBuffer((current) => reconcileTextBuffer(current, value, revision));
  }, [value, revision]);
  useEffect(() => {
    if (buffer.text !== buffer.base)
      localStorage.setItem(storageKey, JSON.stringify(buffer));
    else localStorage.removeItem(storageKey);
  }, [buffer, storageKey]);
  return (
    <section className="text-section">
      <div className="pane-heading">
        <h2>{label}</h2>
        <div className="text-section-actions">
          {generation && (
            <InstructionGenerator
              generation={generation}
              value={buffer.text}
              disabled={busy}
              onApply={(text) => setBuffer((current) => ({ ...current, text }))}
            />
          )}
          <Button
            size="xs"
            variant="secondary"
            disabled={!dirty || busy || (singleLine && !buffer.text.trim())}
            onClick={async () => {
              setBusy(true);
              try {
                const result = await onSave(buffer.text, buffer.revision);
                if (result !== false)
                  setBuffer((current) => ({
                    ...current,
                    base: buffer.text,
                    revision: buffer.revision + 1,
                  }));
              } catch {
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </div>
      {hint && <p className="pane-hint">{hint}</p>}
      {dirty && revision !== buffer.revision && (
        <p className="field-conflict">
          These settings changed elsewhere. Your text is preserved.{' '}
          <button
            onClick={() => setBuffer({ text: value, base: value, revision })}
          >
            Use the saved version
          </button>{' '}
          <button
            onClick={() =>
              setBuffer((current) => ({ ...current, base: value, revision }))
            }
          >
            Keep my version
          </button>
        </p>
      )}
      {singleLine ? (
        <input
          aria-label={label}
          className="field"
          value={buffer.text}
          onChange={(event) =>
            setBuffer((current) => ({ ...current, text: event.target.value }))
          }
          maxLength={maxLength}
        />
      ) : (
        <MarkdownEditor
          aria-label={label}
          className="pane-textarea"
          value={buffer.text}
          onChange={(text) => setBuffer((current) => ({ ...current, text }))}
          placeholder="Write here…"
          maxLength={maxLength}
        />
      )}
    </section>
  );
}
