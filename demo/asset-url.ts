import { store } from './store';
export function assetURL(id: string) {
  return store.images.get(id) ?? '';
}
