import { SelectField } from '../../components/select-field';
import { MoreHorizontal, MessageSquare, Sparkles, Check } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '../../components/ui/dropdown-menu';
import { ActionTooltip } from '../../components/action-tooltip';
import { TagPicker } from '../../components/tag-picker';
import { Textarea } from '../../components/ui/textarea';
import type { ImageValue } from '../../modules/metadata/schema';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ContextMenu } from '@base-ui/react/context-menu';
import ReactCrop, { type PercentCrop } from 'react-image-crop';
import 'react-image-crop/dist/ReactCrop.css';
import type { PlateElementProps } from 'platejs/react';
import { z } from 'zod';
import { LoaderCircle } from 'lucide-react';
import { api, type Note } from '../../lib/api';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';

const imageResult = z.object({ url: z.string() });
type Mode = 'crop' | 'alt' | 'prompt';

// Export in a bounded raster format so edits fit the image upload limit.
function imageData(canvas: HTMLCanvasElement) {
  for (const quality of [0.95, 0.85, 0.7]) {
    const data = canvas.toDataURL('image/webp', quality);
    if (data.length < 1_900_000) return data;
  }
  throw new Error('The edited image is too large. Try a smaller crop.');
}
function canvasFor(width: number, height: number) {
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 2048 / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Image editing is unavailable in this browser');
  return { canvas, context };
}

type ImageActionsProps = {
  documentId: string;
  children: ReactNode;
  onAddNote?: () => void;
  notes?: Pick<Note, 'id' | 'title'>[];
} & (
  | Pick<PlateElementProps, 'editor' | 'element'>
  | {
      imageValue: ImageValue;
      onChange: (value: ImageValue) => Promise<void> | void;
    }
);
export function ImageActions(props: ImageActionsProps) {
  const { documentId, children, onAddNote, notes = [] } = props;
  const container = useRef<HTMLDivElement>(null);
  const revealNote = (id: string) => {
    container.current?.dispatchEvent(
      new CustomEvent('schreibtisch:reveal-annotation', {
        bubbles: true,
        detail: id,
      }),
    );
    document
      .querySelector(`[data-annotation-id="${CSS.escape(id)}"]`)
      ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  const element: ImageValue =
    'element' in props
      ? {
          url: String(props.element.url ?? ''),
          alt: String(
            props.element.alt ??
              (Array.isArray(props.element.caption)
                ? props.element.caption
                    .map((leaf) =>
                      typeof leaf.text === 'string' ? leaf.text : '',
                    )
                    .join('')
                : ''),
          ),
          ...(typeof props.element.originalUrl === 'string'
            ? { originalUrl: props.element.originalUrl }
            : {}),
        }
      : props.imageValue;
  const [mode, setMode] = useState<Mode | null>(null);
  const [source, setSource] = useState('');
  const [result, setResult] = useState<string | null>(null);
  const [resultLoaded, setResultLoaded] = useState(false);
  const [alt, setAlt] = useState('');
  const [prompt, setPrompt] = useState('');
  const [crop, setCrop] = useState<PercentCrop>();
  const [busy, setBusy] = useState(false);
  const [aspect, setAspect] = useState<number>();
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const image = useRef<HTMLImageElement>(null);
  const altInput = useRef<HTMLTextAreaElement>(null);
  const altInputId = useId();
  useEffect(() => {
    if (mode !== 'alt') return;
    const frame = requestAnimationFrame(() => altInput.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [mode]);
  useEffect(() => {
    if (mode === 'alt' && altInput.current) {
      altInput.current.style.height = 'auto';
      altInput.current.style.height = `${altInput.current.scrollHeight}px`;
    }
  }, [mode, alt]);
  const request = useRef<AbortController | null>(null);
  const target = useRef<
    | {
        kind: 'editor';
        editor: PlateElementProps['editor'];
        path: ReturnType<PlateElementProps['editor']['api']['pathRef']>;
        url: string;
      }
    | {
        kind: 'image';
        value: ImageValue;
        onChange: (value: ImageValue) => Promise<void> | void;
      }
    | null
  >(null);
  const release = () => {
    if (target.current?.kind === 'editor') target.current.path.unref();
    target.current = null;
  };
  const close = () => {
    request.current?.abort();
    request.current = null;
    release();
    setMode(null);
    setBusy(false);
    setResult(null);
    setError('');
  };
  useEffect(
    () => () => {
      request.current?.abort();
      release();
    },
    [],
  );
  const perform = async (action: (signal: AbortSignal) => Promise<void>) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    try {
      await action(controller.signal);
    } catch (error) {
      if (!controller.signal.aborted)
        setError(
          error instanceof Error ? error.message : 'Could not edit this image',
        );
    } finally {
      if (request.current === controller) setBusy(false);
    }
  };
  const begin = (next: Mode) => {
    release();
    const url = element.url;
    if ('editor' in props) {
      const path = props.editor.api.findPath(props.element);
      if (!path) return;
      target.current = {
        kind: 'editor',
        editor: props.editor,
        path: props.editor.api.pathRef(path),
        url,
      };
    } else
      target.current = {
        kind: 'image',
        value: props.imageValue,
        onChange: props.onChange,
      };
    setLoaded(false);
    setAspect(undefined);
    setMode(next);
    setSource('');
    setResult(null);
    setCrop(undefined);
    setPrompt('');
    setError('');
    setAlt(element.alt);
    if (next === 'alt') {
      setSource(url);
      return;
    }
    void perform(async (signal) => {
      const prepared = await api(
        `/api/documents/${documentId}/images/prepare`,
        imageResult,
        { method: 'POST', body: { source: url }, signal },
      );
      if (!signal.aborted) setSource(prepared.url);
    });
  };
  const apply = async (patch: { url?: string; alt?: string }) => {
    const current = target.current;
    if (current?.kind === 'image') {
      await current.onChange({
        ...current.value,
        ...(patch.url
          ? { originalUrl: current.value.originalUrl ?? current.value.url }
          : {}),
        ...patch,
      });
      close();
      return;
    }
    if (!current) throw new Error('Image editing session ended');
    const editor = current.editor;
    const path = current.path.current;
    const node = path ? editor.api.node(path)?.[0] : null;
    if (
      !current ||
      !path ||
      !node ||
      node.type !== 'img' ||
      node.url !== current.url
    )
      throw new Error(
        'This image changed while you were editing. Open it again.',
      );
    editor.tf.setNodes(
      {
        ...(patch.url
          ? {
              originalUrl:
                typeof node.originalUrl === 'string'
                  ? node.originalUrl
                  : current.url,
            }
          : {}),
        ...patch,
        ...(patch.alt !== undefined ? { caption: [{ text: patch.alt }] } : {}),
      },
      { at: path },
    );
    close();
  };
  const transform = (rotation: number, flip: boolean) => {
    try {
      const img = image.current;
      if (!img?.naturalWidth) return;
      const { canvas, context } = canvasFor(
        rotation ? img.naturalHeight : img.naturalWidth,
        rotation ? img.naturalWidth : img.naturalHeight,
      );
      context.translate(canvas.width / 2, canvas.height / 2);
      context.rotate((rotation * Math.PI) / 180);
      if (flip) context.scale(-1, 1);
      const width = rotation ? canvas.height : canvas.width;
      const height = rotation ? canvas.width : canvas.height;
      context.drawImage(img, -width / 2, -height / 2, width, height);
      const transformed = imageData(canvas);
      if (transformed !== source) setLoaded(false);
      setSource(transformed);
      setCrop(undefined);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : 'Could not transform the image',
      );
    }
  };
  const saveCrop = () =>
    void perform(async (signal) => {
      const img = image.current;
      if (!img?.naturalWidth) throw new Error('Wait for the image to load');
      const selection = crop ?? { x: 0, y: 0, width: 100, height: 100 };
      const width = (img.naturalWidth * selection.width) / 100;
      const height = (img.naturalHeight * selection.height) / 100;
      if (width < 1 || height < 1) throw new Error('Select an area to crop');
      const { canvas, context } = canvasFor(width, height);
      context.drawImage(
        img,
        (img.naturalWidth * selection.x) / 100,
        (img.naturalHeight * selection.y) / 100,
        width,
        height,
        0,
        0,
        canvas.width,
        canvas.height,
      );
      const saved = await api(
        `/api/documents/${documentId}/images`,
        imageResult,
        {
          method: 'POST',
          body: { source: imageData(canvas), name: 'Cropped image' },
          signal,
        },
      );
      if (!signal.aborted) await apply({ url: saved.url });
    });
  return (
    <>
      <div className="image-with-alt" ref={container}>
        <div className="image-touch-actions">
          <DropdownMenu>
            <ActionTooltip
              label="Image actions"
              description="Edit this image or attach a note."
            >
              <DropdownMenuTrigger
                render={
                  <Button
                    size="icon-sm"
                    variant="secondary"
                    aria-label="Image actions"
                  />
                }
              >
                <MoreHorizontal />
              </DropdownMenuTrigger>
            </ActionTooltip>
            <DropdownMenuContent>
              {onAddNote && (
                <DropdownMenuItem onClick={onAddNote}>
                  Add note
                </DropdownMenuItem>
              )}
              {notes.map((note) => (
                <DropdownMenuItem
                  key={note.id}
                  onClick={() => revealNote(note.id)}
                >
                  View note: {note.title}
                </DropdownMenuItem>
              ))}
              <DropdownMenuItem onClick={() => begin('crop')}>
                Edit image
              </DropdownMenuItem>
              <ActionTooltip
                capability="ai"
                label="Edit image with AI"
                description="Describe how AI should change this image."
              >
                <DropdownMenuItem onClick={() => begin('prompt')}>
                  Edit image with AI…
                </DropdownMenuItem>
              </ActionTooltip>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <ContextMenu.Root>
          <ContextMenu.Trigger
            className="image-actions-trigger"
            onContextMenu={(event) => event.stopPropagation()}
            onClick={() => {
              if (mode === null) begin('alt');
            }}
          >
            {children}
          </ContextMenu.Trigger>
          <ContextMenu.Portal>
            <ContextMenu.Positioner className="z-50">
              <ContextMenu.Popup className="selection-menu">
                {onAddNote && (
                  <ContextMenu.Item onClick={onAddNote}>
                    Add note
                  </ContextMenu.Item>
                )}
                {notes.map((note) => (
                  <ContextMenu.Item
                    key={note.id}
                    onClick={() => revealNote(note.id)}
                  >
                    View note: {note.title}
                  </ContextMenu.Item>
                ))}
                <ContextMenu.Item onClick={() => begin('crop')}>
                  Edit image
                </ContextMenu.Item>
                <ActionTooltip
                  capability="ai"
                  label="Edit image with AI"
                  description="Describe how AI should change this image."
                >
                  <ContextMenu.Item onClick={() => begin('prompt')}>
                    Edit image with AI…
                  </ContextMenu.Item>
                </ActionTooltip>
              </ContextMenu.Popup>
            </ContextMenu.Positioner>
          </ContextMenu.Portal>
        </ContextMenu.Root>
        {notes.length > 0 && (
          <ActionTooltip
            label="Image notes"
            description="Open a note attached to this image."
          >
            <Button
              className="image-notes-toggle"
              size="xs"
              variant="secondary"
              aria-label={`Show ${notes.length} image ${notes.length === 1 ? 'note' : 'notes'}`}
              onClick={() => {
                const note = notes[0];
                if (note) revealNote(note.id);
              }}
            >
              <MessageSquare /> {notes.length}
            </Button>
          </ActionTooltip>
        )}
        <ActionTooltip
          label="Image alt text"
          description="Read, edit, or generate an accessible description of this image."
        >
          <Button
            type="button"
            size="xs"
            variant="secondary"
            className="image-alt-toggle"
            aria-label={element.alt.trim() ? 'Edit alt text' : 'Add alt text'}
            aria-expanded={mode === 'alt'}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              if (mode === 'alt')
                requestAnimationFrame(() => altInput.current?.focus());
              else begin('alt');
            }}
          >
            ALT{!element.alt.trim() && ' +'}
          </Button>
        </ActionTooltip>
        {/^\/api\/assets\/[^/?#]+$/.test(element.url) && (
          <div className="image-tag-control">
            <TagPicker
              documentId={documentId}
              target={{
                kind: 'image',
                id: element.url.split('/').at(-1) ?? '',
              }}
            />
          </div>
        )}
      </div>
      {mode === 'alt' && (
        <div
          className="image-alt-editor"
          contentEditable={false}
          onBlur={(event) => {
            if (event.currentTarget.contains(event.relatedTarget) || busy)
              return;
            if (alt === element.alt) close();
            else
              void perform(async () => {
                await apply({ alt });
              });
          }}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === 'Escape') {
              event.preventDefault();
              close();
            }
            if (
              event.target === altInput.current &&
              event.key === 'Enter' &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              if (!busy)
                void perform(async () => {
                  await apply({ alt });
                });
            }
          }}
        >
          <div className="image-alt-header">
            <label htmlFor={altInputId} className="image-alt-heading">
              Alt text
            </label>
            <ActionTooltip
              capability="ai"
              label="Generate alt text"
              description="Use AI to describe this image for people who cannot see it."
            >
              <Button
                type="button"
                size="xs"
                variant="ghost"
                disabled={busy}
                onClick={() =>
                  void perform(async (signal) => {
                    const description = await api(
                      `/api/documents/${documentId}/images/alt`,
                      z.object({ alt: z.string() }),
                      { method: 'POST', body: { source }, signal },
                    );
                    if (!signal.aborted) {
                      setAlt(description.alt);
                      requestAnimationFrame(() => altInput.current?.focus());
                    }
                  })
                }
              >
                {busy ? (
                  <LoaderCircle className="animate-spin" />
                ) : (
                  <Sparkles />
                )}
                Generate
              </Button>
            </ActionTooltip>
          </div>
          <Textarea
            id={altInputId}
            ref={altInput}
            className="image-alt-input"
            aria-describedby={`${altInputId}-hint`}
            value={alt}
            maxLength={2000}
            rows={3}
            disabled={busy}
            placeholder="Describe what matters in this image…"
            onChange={(event) => setAlt(event.target.value)}
          />
          <div className="image-alt-footer">
            <span id={`${altInputId}-hint`}>
              Leave empty for a decorative image.
            </span>
            <ActionTooltip
              label="Save alt text"
              description="Save this description and close the editor."
              shortcut="Enter"
            >
              <Button
                type="button"
                size="xs"
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  if (alt === element.alt) close();
                  else
                    void perform(async () => {
                      await apply({ alt });
                    });
                }}
              >
                <Check /> Done
              </Button>
            </ActionTooltip>
          </div>
          {error && (
            <p role="alert" className="image-edit-error">
              {error}
            </p>
          )}
        </div>
      )}
      <Dialog
        open={mode === 'crop' || mode === 'prompt'}
        onOpenChange={(open) => {
          if (!open) close();
        }}
      >
        <DialogContent className="image-edit-dialog">
          <DialogHeader>
            <DialogTitle>
              {mode === 'crop' ? 'Edit image' : 'Edit image with AI'}
            </DialogTitle>
          </DialogHeader>
          {mode === 'crop' && source && (
            <>
              <ReactCrop
                aspect={aspect}
                crop={crop}
                onChange={(_, percent) => setCrop(percent)}
              >
                <img
                  ref={image}
                  onLoad={() => setLoaded(true)}
                  src={source}
                  alt="Image to crop"
                  onError={() => setError('Could not load this image')}
                />
              </ReactCrop>
              <div className="image-edit-tools">
                <SelectField
                  aria-label="Crop aspect ratio"
                  value={aspect === undefined ? 'free' : String(aspect)}
                  onValueChange={(value) => {
                    setAspect(value === 'free' ? undefined : Number(value));
                    setCrop(undefined);
                  }}
                  options={[
                    { value: 'free', label: 'Free crop' },
                    { value: '1', label: 'Square' },
                    { value: String(16 / 9), label: '16:9' },
                    { value: String(4 / 3), label: '4:3' },
                  ]}
                />
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy || !loaded}
                  onClick={() => transform(-90, false)}
                >
                  Rotate left
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy || !loaded}
                  onClick={() => transform(90, false)}
                >
                  Rotate right
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy || !loaded}
                  onClick={() => transform(0, true)}
                >
                  Flip
                </Button>
                {typeof element.originalUrl === 'string' && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() =>
                      void perform(async (signal) => {
                        const original = await api(
                          `/api/documents/${documentId}/images/prepare`,
                          imageResult,
                          {
                            method: 'POST',
                            body: { source: element.originalUrl },
                            signal,
                          },
                        );
                        if (!signal.aborted) {
                          if (original.url !== source) setLoaded(false);
                          setSource(original.url);
                          setCrop(undefined);
                        }
                      })
                    }
                  >
                    Reset to original
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => setCrop(undefined)}
                >
                  Clear crop
                </Button>
              </div>
            </>
          )}
          {mode === 'prompt' && (
            <div
              className="image-edit-stage"
              aria-busy={busy || (!!result && !resultLoaded)}
            >
              {source && (
                <img
                  key={result ?? source}
                  className="image-edit-preview"
                  src={result ?? source}
                  alt={alt}
                  onLoad={() => {
                    if (result) setResultLoaded(true);
                  }}
                  onError={() => {
                    setResult(null);
                    setError('Could not load the image. Please try again.');
                  }}
                />
              )}
              {(busy || (!!result && !resultLoaded)) && (
                <div className="image-edit-progress" role="status">
                  <LoaderCircle aria-hidden="true" />
                  <span>
                    {result
                      ? busy
                        ? 'Applying image…'
                        : 'Loading result…'
                      : source
                        ? 'Editing image…'
                        : 'Loading image…'}
                  </span>
                </div>
              )}
            </div>
          )}
          {mode === 'prompt' && !busy && !result && (
            <form
              id="image-edit-prompt"
              onSubmit={(event) => {
                event.preventDefault();
                event.stopPropagation();
                void perform(async (signal) => {
                  const generated = await api(
                    `/api/documents/${documentId}/images/edit`,
                    imageResult,
                    { method: 'POST', body: { source, prompt }, signal },
                  );
                  if (!signal.aborted) {
                    setResultLoaded(false);
                    setResult(generated.url);
                  }
                });
              }}
            >
              <textarea
                className="field"
                aria-label="Image edit prompt"
                rows={3}
                value={prompt}
                maxLength={6000}
                onChange={(event) => setPrompt(event.target.value)}
                placeholder="What should change in this image?"
              />
            </form>
          )}
          {busy && mode === 'crop' && (
            <p role="status">{source ? 'Saving image…' : 'Loading image…'}</p>
          )}
          {error && (
            <p role="alert" className="image-edit-error">
              {error}
            </p>
          )}
          <div className="image-edit-tools">
            <Button variant="ghost" onClick={close}>
              {mode === 'prompt' && result ? 'Discard' : 'Cancel'}
            </Button>
            {mode === 'prompt' && !busy && !result && (
              <Button
                type="submit"
                form="image-edit-prompt"
                disabled={!source || !prompt.trim()}
              >
                Generate edit
              </Button>
            )}
            {(mode === 'crop' || (mode === 'prompt' && result)) && (
              <Button
                disabled={
                  busy ||
                  !source ||
                  (mode === 'crop' && !loaded) ||
                  (mode === 'prompt' && (!result || !resultLoaded))
                }
                onClick={() => {
                  if (mode === 'crop') {
                    saveCrop();
                    return;
                  }
                  void perform(async () => {
                    if (result) await apply({ url: result });
                  });
                }}
              >
                {mode === 'crop' ? 'Save image' : 'Apply'}
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
