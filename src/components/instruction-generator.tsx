import { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { api } from '../lib/api';
import {
  generatedInstructionsSchema,
  type InstructionGenerationTarget,
} from '../modules/settings/instruction-generation';
import { ActionTooltip } from './action-tooltip';
import { Markdown } from './markdown';
import { Button } from './ui/button';
import { Textarea } from './ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from './ui/dialog';
import { ScrollArea } from './ui/scroll-area';

export function InstructionGenerator({
  generation,
  value,
  disabled,
  onApply,
}: {
  generation: InstructionGenerationTarget;
  value: string;
  disabled?: boolean;
  onApply: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [brief, setBrief] = useState('');
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  const source = useRef('');
  const style = generation.kind === 'writing-style';
  const title = style ? 'Generate writing style' : 'Generate AI instructions';
  const stale = source.current !== value;
  useEffect(() => () => request.current?.abort(), []);
  const close = () => {
    request.current?.abort();
    request.current = null;
    setBusy(false);
    setOpen(false);
  };
  return (
    <>
      <ActionTooltip
        capability="ai"
        label={title}
        description="Describe what you want, then review and apply the generated text. Save the setting when ready."
      >
        <Button
          size="xs"
          variant="ghost"
          disabled={disabled}
          onClick={() => {
            source.current = value;
            setBrief('');
            setResult('');
            setError('');
            setOpen(true);
          }}
        >
          <Sparkles size={14} />
          Generate
        </Button>
      </ActionTooltip>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) close();
        }}
      >
        <DialogContent className="instruction-generator-dialog">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>
              For{' '}
              {generation.target.scope === 'global'
                ? 'your global defaults'
                : `this ${generation.target.scope}`}
              . Existing instructions will be revised to match your request.
            </DialogDescription>
          </DialogHeader>
          <ScrollArea className="instruction-generator-body">
            <form
              onSubmit={async (event) => {
                event.preventDefault();
                if (busy || !brief.trim()) return;
                const controller = new AbortController();
                request.current = controller;
                setBusy(true);
                setError('');
                try {
                  const generated = await api(
                    '/api/generate-instructions',
                    generatedInstructionsSchema,
                    {
                      method: 'POST',
                      signal: controller.signal,
                      body: { ...generation, brief, existing: source.current },
                    },
                  );
                  if (request.current === controller) setResult(generated.text);
                } catch (error) {
                  if (!controller.signal.aborted)
                    setError(
                      error instanceof Error
                        ? error.message
                        : 'Could not generate instructions',
                    );
                } finally {
                  if (request.current === controller) {
                    request.current = null;
                    setBusy(false);
                  }
                }
              }}
            >
              <label htmlFor={`generation-brief-${generation.kind}`}>
                {style
                  ? 'Describe your writing style'
                  : 'What should the assistant know or do?'}
              </label>
              <Textarea
                id={`generation-brief-${generation.kind}`}
                autoFocus
                value={brief}
                onChange={(event) => setBrief(event.target.value)}
                disabled={busy}
                maxLength={4000}
                rows={4}
                placeholder={
                  style
                    ? 'Conversational technical writing, short paragraphs, dry humor, no marketing language…'
                    : 'Help me write technical blog posts for developers. Prefer primary sources and ask before changing factual claims…'
                }
              />
              <div className="instruction-generation-submit">
                {busy && <span role="status">Generating…</span>}
                <Button
                  type="submit"
                  size="sm"
                  disabled={busy || !brief.trim() || stale}
                >
                  {result ? 'Generate again' : 'Generate'}
                </Button>
              </div>
            </form>
            {error && (
              <p role="alert" className="field-conflict">
                {error}
              </p>
            )}
            {stale && (
              <p role="alert" className="field-conflict">
                The setting changed while this dialog was open. Close it and
                generate again to preserve your latest edits.
              </p>
            )}
            {result && (
              <div
                className="generated-instructions"
                aria-label="Generated instructions"
              >
                <Markdown>{result}</Markdown>
              </div>
            )}
          </ScrollArea>
          <div className="dialog-actions">
            <Button variant="ghost" size="sm" onClick={close}>
              {busy ? 'Cancel' : 'Discard'}
            </Button>
            {result && (
              <Button
                size="sm"
                disabled={busy || stale || disabled}
                onClick={() => {
                  onApply(result);
                  close();
                }}
              >
                Apply to editor
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
