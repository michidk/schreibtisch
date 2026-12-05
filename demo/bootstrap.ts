import { handleRequest } from './store';
class MemoryStorage implements Storage {
  private values = new Map<string, string>();
  get length() {
    return this.values.size;
  }
  clear() {
    this.values.clear();
  }
  getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  key(index: number) {
    return [...this.values.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this.values.delete(key);
  }
  setItem(key: string, value: string) {
    this.values.set(key, String(value));
  }
}
// All preference writes from shared UI and third-party theme code remain ephemeral.
Object.defineProperty(window, 'localStorage', { value: new MemoryStorage() });
Object.defineProperty(window, 'sessionStorage', { value: new MemoryStorage() });
const fetchResource = window.fetch.bind(window);
const demoFetch: (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response> = async (input, init) => {
  const url = new URL(
    input instanceof Request ? input.url : String(input),
    location.href,
  );
  if (url.pathname.startsWith('/api/')) {
    try {
      return await handleRequest(url, init);
    } catch (error) {
      return Response.json(
        {
          error:
            error instanceof Error ? error.message : 'Invalid demo request',
        },
        { status: 400 },
      );
    }
  }
  // The demo may load its bundled resources and user-selected image URLs, never a provider.
  if (url.origin !== location.origin)
    throw new Error('External requests are unavailable in demo mode.');
  return fetchResource(input, init);
};

window.fetch = Object.assign(demoFetch, { preconnect: fetch.preconnect });
