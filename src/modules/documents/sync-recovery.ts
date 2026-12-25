import type { HocuspocusProvider } from '@hocuspocus/provider';

export function observeSyncRecovery(
  provider: HocuspocusProvider,
  browser: {
    window: EventTarget;
    document: EventTarget & { visibilityState: string };
  },
  onReady: () => void,
  timeoutMs = 5000,
) {
  const transport = provider.configuration.websocketProvider;
  let pending = false;
  let requestId: string | undefined;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clear = () => {
    clearTimeout(timer);
    timer = undefined;
    pending = false;
    requestId = undefined;
  };
  const restart = () => {
    clear();
    if (disposed || browser.document.visibilityState !== 'visible') return;
    const socket = transport.webSocket;
    transport.disconnect();
    // Safari can leave close() pending forever after sleep. Deliver the missing
    // close event so the SDK releases that socket and resets its document handshake.
    if (socket && transport.webSocket === socket)
      socket.dispatchEvent(new Event('close'));
    void transport.connect();
  };
  const completed = () => {
    if (!pending || !provider.isSynced) return;
    clear();
    onReady();
  };
  const acknowledged = ({ payload }: { payload: string }) => {
    if (!pending || !requestId) return;
    let message: unknown;
    try {
      message = JSON.parse(payload);
    } catch {
      return;
    }
    if (
      message &&
      typeof message === 'object' &&
      'type' in message &&
      message.type === 'saved' &&
      'requestId' in message &&
      message.requestId === requestId
    )
      completed();
  };
  const recover = () => {
    if (disposed || pending || browser.document.visibilityState !== 'visible')
      return;
    pending = true;
    timer = setTimeout(restart, timeoutMs);
    if (transport.status === 'connected' && provider.isSynced) {
      requestId = crypto.randomUUID();
      provider.sendStateless(JSON.stringify({ type: 'flush', requestId }));
    } else if (transport.status === 'disconnected') void transport.connect();
  };
  const events = ['focus', 'pageshow', 'online'];
  for (const event of events) browser.window.addEventListener(event, recover);
  browser.document.addEventListener('visibilitychange', recover);
  provider.on('synced', completed);
  provider.on('stateless', acknowledged);
  return () => {
    disposed = true;
    clear();
    for (const event of events)
      browser.window.removeEventListener(event, recover);
    browser.document.removeEventListener('visibilitychange', recover);
    provider.off('synced', completed);
    provider.off('stateless', acknowledged);
  };
}
