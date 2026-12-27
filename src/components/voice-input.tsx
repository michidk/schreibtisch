import { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';
import { z } from 'zod';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import {
  publicAIConfigurationSchema,
  taskAssignment,
} from '../modules/ai/config';
import { IconButton } from './icon-button';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './ui/dialog';

export type DictationContext = {
  target: 'document' | 'chat' | 'note';
  before: string;
  after: string;
};
const resultSchema = z.object({
  transcript: z.string(),
  text: z.string(),
  refined: z.boolean(),
  warning: z.string(),
});
type Phase = 'ready' | 'starting' | 'recording' | 'transcribing' | 'review';
export function VoiceInput({
  documentId,
  capture,
  insert,
  disabled,
  release,
}: {
  documentId: string;
  capture: () => DictationContext | Promise<DictationContext>;
  insert: (text: string) => void | Promise<void>;
  disabled?: boolean;
  release?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const configuration = useQuery({
    queryKey: ['ai-providers'],
    queryFn: () => api('/api/settings/providers', publicAIConfigurationSchema),
    enabled: !disabled,
  });
  const assignment =
    configuration.data &&
    taskAssignment(configuration.data.value, 'transcription');
  const configured =
    !!assignment?.providerId &&
    !!assignment.model &&
    !!configuration.data?.credentials[assignment.providerId];
  const [phase, setPhase] = useState<Phase>('ready');
  const [text, setText] = useState('');
  const [transcript, setTranscript] = useState('');
  const [error, setError] = useState('');
  const [seconds, setSeconds] = useState(0);
  const [refined, setRefined] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const request = useRef<AbortController | null>(null);
  const recording = useRef<Blob | null>(null);
  const context = useRef<DictationContext | null>(null);
  const lifetime = useRef(0);
  const callbacks = useRef({ capture, insert, release });
  callbacks.current = { capture, insert, release };
  const cleanup = () => {
    lifetime.current++;
    if (recorder.current?.state === 'recording') {
      recorder.current.onstop = null;
      recorder.current.stop();
    }
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    request.current?.abort();
  };
  useEffect(
    () => () => {
      cleanup();
      callbacks.current.release?.();
    },
    [],
  );
  useEffect(() => {
    if (phase !== 'recording') return;
    const timer = setInterval(() => setSeconds((value) => value + 1), 1000);
    const stop = setTimeout(
      () => recorder.current?.state === 'recording' && recorder.current.stop(),
      180000,
    );
    return () => {
      clearInterval(timer);
      clearTimeout(stop);
    };
  }, [phase]);
  const transcribe = async () => {
    if (!recording.current || !context.current) return;
    setPhase('transcribing');
    setError('');
    const controller = new AbortController();
    const attempt = lifetime.current;
    request.current = controller;
    try {
      const form = new FormData();
      form.set('audio', recording.current, 'recording');
      form.set('context', JSON.stringify(context.current));
      const response = await fetch(`/api/documents/${documentId}/voice`, {
        method: 'POST',
        body: form,
        signal: controller.signal,
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const failure = z.object({ error: z.string() }).safeParse(data);
        throw new Error(
          failure.success ? failure.data.error : 'Transcription failed.',
        );
      }
      if (controller.signal.aborted || attempt !== lifetime.current) return;
      const result = resultSchema.parse(data);
      setText(result.text);
      setTranscript(result.transcript);
      setRefined(result.refined);
      setError(result.warning);
      setPhase('review');
    } catch (error) {
      if (!controller.signal.aborted && attempt === lifetime.current) {
        setError(
          error instanceof Error ? error.message : 'Transcription failed',
        );
        setPhase('ready');
      }
    }
  };
  const start = async () => {
    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setError(
        'Microphone recording requires HTTPS and a browser with audio recording support.',
      );
      return;
    }
    const attempt = ++lifetime.current;
    setPhase('starting');
    setError('');
    try {
      // Request microphone access directly from the user gesture, including on iOS.
      const audio = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (attempt !== lifetime.current) {
        audio.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = audio;
      context.current = await callbacks.current.capture();
      if (attempt !== lifetime.current) {
        audio.getTracks().forEach((track) => track.stop());
        return;
      }
      const mimeType = [
        'audio/webm;codecs=opus',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ].find((type) => MediaRecorder.isTypeSupported(type));
      const media = new MediaRecorder(
        audio,
        mimeType ? { mimeType } : undefined,
      );
      recorder.current = media;
      const chunks: Blob[] = [];
      let size = 0;
      media.ondataavailable = (event) => {
        if (event.data.size) {
          chunks.push(event.data);
          size += event.data.size;
          if (size > 11_000_000 && media.state === 'recording') media.stop();
        }
      };
      media.onstop = () => {
        audio.getTracks().forEach((track) => track.stop());
        if (attempt !== lifetime.current) return;
        recording.current = new Blob(chunks, { type: media.mimeType });
        void transcribe();
      };
      media.onerror = () => {
        media.onstop = null;
        if (attempt !== lifetime.current) return;
        audio.getTracks().forEach((track) => track.stop());
        setError('Recording failed. Try again.');
        setPhase('ready');
      };
      recording.current = null;
      setSeconds(0);
      setText('');
      setTranscript('');
      media.start(1000);
      setPhase('recording');
    } catch (error) {
      if (attempt === lifetime.current) {
        stream.current?.getTracks().forEach((track) => track.stop());
        setError(
          error instanceof Error
            ? error.message
            : 'Could not access microphone',
        );
        setPhase('ready');
      }
    }
  };
  const close = () => {
    cleanup();
    callbacks.current.release?.();
    setOpen(false);
    setPhase('ready');
    recording.current = null;
  };
  return (
    <>
      <IconButton
        capability="ai"
        aria-label={configured ? 'Dictate text' : 'Set up voice transcription'}
        description={
          configured
            ? 'Record speech, review the transcript, then insert it.'
            : 'Voice transcription needs a provider and model. Open setup help to see what is missing.'
        }
        className={!configured ? 'voice-setup-button' : undefined}
        disabled={disabled || configuration.isPending}
        onMouseDown={(event) => event.preventDefault()}
        onClick={async () => {
          setError('');
          try {
            context.current = await callbacks.current.capture();
            setOpen(true);
          } catch (error) {
            setError(
              error instanceof Error
                ? error.message
                : 'Could not capture insertion point',
            );
            setOpen(true);
          }
        }}
      >
        <Mic />
      </IconButton>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!value) close();
        }}
      >
        <DialogContent className="voice-dialog" initialFocus={false}>
          <DialogHeader>
            <DialogTitle>Dictate text</DialogTitle>
          </DialogHeader>
          <p className="pane-hint">
            Record up to three minutes. Audio is sent to your configured
            transcription provider and is not saved by Schreibtisch. Review
            before inserting.
          </p>
          {!configured && phase === 'ready' && (
            <p className="pane-hint" role="status">
              {configuration.isPending
                ? 'Checking transcription configuration…'
                : configuration.error
                  ? configuration.error.message
                  : 'Set a transcription provider, API key, and model in Global settings → AI providers and tasks before recording.'}
            </p>
          )}
          <p role="status">
            {phase === 'recording'
              ? `Recording · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
              : phase === 'starting'
                ? 'Opening microphone…'
                : phase === 'transcribing'
                  ? 'Transcribing and preparing text…'
                  : phase === 'review'
                    ? refined
                      ? 'Refined transcript'
                      : 'Transcript'
                    : 'Ready to record'}
          </p>
          {error && (
            <p role="alert" className="field-conflict">
              {error}
            </p>
          )}
          {phase === 'review' && (
            <>
              <textarea
                className="field voice-transcript"
                aria-label="Dictation transcript"
                rows={8}
                value={text}
                onChange={(event) => setText(event.target.value)}
              />
              <details>
                <summary>Original transcript</summary>
                <p className="voice-original">{transcript}</p>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setText(transcript)}
                >
                  Use original
                </Button>
              </details>
            </>
          )}
          <div className="dialog-actions">
            <Button variant="ghost" onClick={close}>
              Discard
            </Button>
            {phase === 'ready' && (
              <>
                <Button disabled={!configured} onClick={() => void start()}>
                  <Mic />
                  Start recording
                </Button>
                {recording.current && (
                  <Button variant="secondary" onClick={() => void transcribe()}>
                    Retry transcription
                  </Button>
                )}
              </>
            )}
            {phase === 'recording' && (
              <Button onClick={() => recorder.current?.stop()}>
                <Square />
                Stop recording
              </Button>
            )}
            {phase === 'review' && (
              <Button
                disabled={!text.trim()}
                onClick={async () => {
                  try {
                    await callbacks.current.insert(text);
                    close();
                  } catch (error) {
                    setError(
                      error instanceof Error
                        ? error.message
                        : 'Could not insert text',
                    );
                  }
                }}
              >
                Insert text
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
