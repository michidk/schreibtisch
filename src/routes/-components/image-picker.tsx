import { assetURL } from '../../platform/asset-url';
import { ActionTooltip } from '../../components/action-tooltip';
import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { api, type Document } from '../../lib/api';
import type { ImageValue } from '../../modules/metadata/schema';
import { Button } from '../../components/ui/button';
import { ImageActions } from './image-actions';

async function uploadData(file: File) {
  if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type))
    throw new Error('Choose a PNG, JPEG, GIF, or WebP image');
  if (file.size > 20_000_000)
    throw new Error('Choose an image smaller than 20 MB');
  if (file.size < 1_400_000)
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () =>
        typeof reader.result === 'string'
          ? resolve(reader.result)
          : reject(new Error('Could not read the file'));
      reader.onerror = () => reject(new Error('Could not read the file'));
      reader.readAsDataURL(file);
    });
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not resize the image');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.95, 0.85, 0.7]) {
      const data = canvas.toDataURL('image/webp', quality);
      if (data.length < 1_900_000) return data;
    }
    throw new Error(
      'This image is too large to upload. Choose a smaller image.',
    );
  } finally {
    bitmap.close();
  }
}
export function ImagePicker({
  document,
  value,
  onChange,
  invalidate,
}: {
  document: Document;
  value: ImageValue | null;
  onChange: (value: ImageValue) => void;
  invalidate: () => void;
}) {
  const [mode, setMode] = useState<'upload' | 'existing' | 'generate'>(
    'upload',
  );
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const run = async (action: (signal: AbortSignal) => Promise<void>) => {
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
          error instanceof Error ? error.message : 'Could not load the image',
        );
    } finally {
      if (request.current === controller) setBusy(false);
    }
  };
  return (
    <div className="image-picker">
      {value && (
        <ImageActions
          imageValue={value}
          documentId={document.id}
          onChange={onChange}
        >
          <img className="metadata-image" src={value.url} alt={value.alt} />
        </ImageActions>
      )}
      {value && (
        <p className="pane-hint">
          Use Image actions to crop or edit with AI. Click the image or ALT to
          edit its description.
        </p>
      )}
      <div className="image-picker-tabs">
        {(['upload', 'existing', 'generate'] as const).map((tab) => (
          <ActionTooltip
            key={tab}
            label={
              tab === 'generate'
                ? 'Generate image'
                : tab === 'upload'
                  ? 'Upload image'
                  : 'Existing images'
            }
            capability={tab === 'generate' ? 'ai' : undefined}
          >
            <Button
              type="button"
              size="sm"
              variant={mode === tab ? 'secondary' : 'ghost'}
              disabled={busy}
              onClick={() => setMode(tab)}
            >
              {tab === 'upload'
                ? 'Upload'
                : tab === 'existing'
                  ? 'Existing images'
                  : 'Generate'}
            </Button>
          </ActionTooltip>
        ))}
      </div>
      {mode === 'upload' && (
        <input
          className="field"
          aria-label="Upload image"
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          disabled={busy}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (!file) return;
            void run(async (signal) => {
              const source = await uploadData(file);
              signal.throwIfAborted();
              const saved = await api(
                `/api/documents/${document.id}/images`,
                z.object({ url: z.string() }),
                { method: 'POST', body: { source, name: file.name }, signal },
              );
              if (!signal.aborted) {
                onChange({ url: saved.url, alt: '' });
                invalidate();
              }
            });
            event.target.value = '';
          }}
        />
      )}
      {mode === 'existing' && (
        <div className="image-library">
          {document.assets.map((asset) => (
            <button
              type="button"
              key={asset.id}
              title={asset.name}
              aria-label={`Use ${asset.name}`}
              onClick={() => onChange({ url: assetURL(asset.id), alt: '' })}
            >
              <img src={assetURL(asset.id)} alt={asset.name} loading="lazy" />
            </button>
          ))}
          {!document.assets.length && (
            <p className="pane-hint">No images in this document yet.</p>
          )}
        </div>
      )}
      {mode === 'generate' && (
        <>
          <textarea
            className="field"
            aria-label="Image generation prompt"
            placeholder="Describe the image…"
            rows={3}
            value={prompt}
            maxLength={6000}
            disabled={busy}
            onChange={(event) => setPrompt(event.target.value)}
          />
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={busy || !prompt.trim()}
            onClick={() =>
              void run(async (signal) => {
                const saved = await api(
                  `/api/documents/${document.id}/images/generate`,
                  z.object({ url: z.string() }),
                  { method: 'POST', body: { prompt }, signal },
                );
                if (!signal.aborted) {
                  onChange({ url: saved.url, alt: '' });
                  invalidate();
                }
              })
            }
          >
            Generate image
          </Button>
        </>
      )}
      {busy && (
        <p role="status">
          {mode === 'generate' ? 'Generating image…' : 'Uploading image…'}
        </p>
      )}
      {error && (
        <p role="alert" className="image-edit-error">
          {error}
        </p>
      )}
    </div>
  );
}
