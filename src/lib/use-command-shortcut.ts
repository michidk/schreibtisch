import { useEffect, useEffectEvent } from 'react';

export function useCommandShortcut(onToggle: () => void) {
  const toggle = useEffectEvent(onToggle);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (!event.repeat) toggle();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
