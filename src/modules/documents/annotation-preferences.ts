import { useSyncExternalStore } from 'react';

const key = 'schreibtisch.annotations-hidden';
const changed = 'schreibtisch:annotations-visibility';
const subscribe = (notify: () => void) => {
  window.addEventListener('storage', notify);
  window.addEventListener(changed, notify);
  return () => {
    window.removeEventListener('storage', notify);
    window.removeEventListener(changed, notify);
  };
};
export function useAnnotationsHidden() {
  return useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(key) === 'true',
    () => false,
  );
}
export function toggleAnnotations() {
  localStorage.setItem(key, String(localStorage.getItem(key) !== 'true'));
  window.dispatchEvent(new Event(changed));
}

// A centered 760px document needs 240px on either side for its annotation rail.
export const annotationRailMinWidth = 1240;
