import { ActionTooltip } from '../../components/action-tooltip';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useEditorRef, useEditorSelector } from 'platejs/react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import {
  defaultFooterItems,
  footerSettingsSchema,
} from '../../modules/settings/schema';
import { documentStatistics } from '../../modules/documents/statistics';
import {
  currentWpm,
  typingHistogram,
  type TypingSample,
} from '../../modules/documents/typing-speed';

export function DocumentStatistics() {
  const editor = useEditorRef();
  const value = useEditorSelector((editor) => editor.children, []);
  const counts = useMemo(() => documentStatistics(value), [value]);
  const query = useQuery({
    queryKey: ['footer-settings'],
    queryFn: () => api('/api/settings/footer', footerSettingsSchema),
  });
  const visible = query.data?.value ?? defaultFooterItems;
  const samples = useRef<TypingSample[]>([]);
  const [activity, setActivity] = useState({
    wpm: 0,
    bins: Array.from({ length: 30 }, () => 0),
  });
  useEffect(() => {
    const update = () => {
      const now = performance.now();
      samples.current = samples.current.filter(
        (sample) => sample.time > now - 60_000,
      );
      setActivity({
        wpm: currentWpm(samples.current, now),
        bins: typingHistogram(samples.current, now),
      });
    };
    const input = (event: InputEvent) => {
      if (
        !event.isTrusted ||
        !editor.api.isFocused() ||
        !(event.target instanceof HTMLElement) ||
        !event.target.closest('[data-slate-editor]') ||
        event.isComposing ||
        event.inputType !== 'insertText' ||
        !event.data
      )
        return;
      samples.current.push({
        time: performance.now(),
        characters: Array.from(event.data).length,
      });
      update();
    };
    const composition = (event: CompositionEvent) => {
      if (
        !event.isTrusted ||
        !editor.api.isFocused() ||
        !(event.target instanceof HTMLElement) ||
        !event.target.closest('[data-slate-editor]') ||
        !event.data
      )
        return;
      samples.current.push({
        time: performance.now(),
        characters: Array.from(event.data).length,
      });
      update();
    };
    document.addEventListener('compositionend', composition);
    document.addEventListener('beforeinput', input);
    const timer = window.setInterval(update, 1000);
    return () => {
      document.removeEventListener('compositionend', composition);
      document.removeEventListener('beforeinput', input);
      window.clearInterval(timer);
    };
  }, [editor]);
  if (!Object.values(visible).some(Boolean)) return null;
  return (
    <footer className="document-statistics" aria-label="Document statistics">
      {visible.wpm && (
        <ActionTooltip
          label="Current typing speed"
          description="Weighted over the last 15 seconds, fading to zero when you pause. The bars show typing over the last minute. One word equals five characters; paste and AI edits are excluded."
        >
          <span className="document-wpm" tabIndex={0}>
            <svg
              className="wpm-histogram"
              viewBox="0 0 90 24"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              {activity.bins.map((count, index) => {
                const height = (count / Math.max(10, ...activity.bins)) * 24;
                return (
                  <rect
                    key={index}
                    x={index * 3}
                    y={24 - height}
                    width={2}
                    height={height}
                    rx={0.5}
                  />
                );
              })}
            </svg>
            <span className="wpm-label">
              <span className="document-statistic-count">{activity.wpm}</span>{' '}
              WPM
            </span>
          </span>
        </ActionTooltip>
      )}
      {Object.entries(counts)
        .filter(
          ([label]) =>
            visible[footerSettingsSchema.shape.value.keyof().parse(label)],
        )
        .map(([label, count]) => (
          <span key={label}>
            <span className="document-statistic-count">
              {count.toLocaleString()}
            </span>{' '}
            {count === 1 ? label.slice(0, -1) : label}
          </span>
        ))}
    </footer>
  );
}
