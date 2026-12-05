import { useCallback, useEffect, useRef, useState } from 'react';

export function useZenMode() {
  const [zen, setZen] = useState(false);
  const ownsFullscreen = useRef(false);
  const exit = useCallback(() => {
    setZen(false);
    if (ownsFullscreen.current && document.fullscreenElement) {
      ownsFullscreen.current = false;
      void document.exitFullscreen().catch(() => {});
    }
  }, []);
  const enter = useCallback(() => {
    setZen(true);
    if (
      !document.fullscreenElement &&
      document.documentElement.requestFullscreen
    ) {
      ownsFullscreen.current = true;
      void document.documentElement.requestFullscreen().catch(() => {
        // Keep the distraction-free layout when fullscreen is unavailable.
        ownsFullscreen.current = false;
      });
    }
  }, []);
  useEffect(() => {
    const fullscreenChanged = () => {
      if (ownsFullscreen.current && !document.fullscreenElement) {
        ownsFullscreen.current = false;
        setZen(false);
      }
    };
    document.addEventListener('fullscreenchange', fullscreenChanged);
    return () => {
      document.removeEventListener('fullscreenchange', fullscreenChanged);
      if (ownsFullscreen.current && document.fullscreenElement) {
        ownsFullscreen.current = false;
        void document.exitFullscreen().catch(() => {});
      }
    };
  }, []);
  useEffect(() => {
    if (!zen) return;
    const keys = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !event.defaultPrevented &&
        !document.querySelector('[role="dialog"]')
      ) {
        event.preventDefault();
        exit();
      }
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, [zen, exit]);
  return { zen, enter, exit };
}
