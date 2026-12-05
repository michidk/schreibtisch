import { useEffect } from 'react';

/** Follow the visible viewport when a phone's keyboard opens. */
export function useViewportHeight() {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => {
      if (viewport.scale === 1)
        document.documentElement.style.setProperty(
          '--app-height',
          `${viewport.height}px`,
        );
    };
    update();
    viewport.addEventListener('resize', update);
    return () => {
      viewport.removeEventListener('resize', update);
      document.documentElement.style.removeProperty('--app-height');
    };
  }, []);
}
