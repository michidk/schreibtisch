import { expect, spyOn, test } from 'bun:test';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { observeSyncRecovery } from '../../src/modules/documents/sync-recovery';
import { observeSyncConnection } from '../../src/modules/documents/sync-connection';
import { createSyncHost } from '../../src/server/sync-host';

class Page extends EventTarget {
  visibilityState = 'visible';
}

async function wait(condition: () => boolean) {
  const end = Date.now() + 2000;
  while (!condition()) {
    if (Date.now() > end) throw new Error('Recovery timed out');
    await Bun.sleep(5);
  }
}

async function session() {
  const host = createSyncHost({
    onStateless: async ({ payload, connection }) => {
      const message = JSON.parse(payload);
      if (message.type === 'flush') {
        connection.sendStateless(
          JSON.stringify({
            type: 'saved',
            requestId: message.requestId,
          }),
        );
      }
    },
  });
  await host.listen(0);
  const provider = new HocuspocusProvider({
    url: host.webSocketURL,
    name: 'resume',
  });
  await wait(() => provider.isSynced);
  const transport = provider.configuration.websocketProvider;
  // Model a suspended tab: the SDK's regular checker does not run.
  clearInterval(transport.intervals.connectionChecker);
  const browser = { window: new EventTarget(), document: new Page() };
  const close = async () => {
    provider.destroy();
    transport.destroy();
    await host.destroy();
  };
  return { host, provider, transport, browser, close };
}

test('returning to a sleeping tab replaces a half-open Safari socket and reconciles unsent edits', async () => {
  const { host, provider, transport, browser, close } = await session();
  const originalDocument = provider.document;
  const oldSocket = transport.webSocket!;
  const send = spyOn(oldSocket, 'send').mockImplementation(() => {});
  const stuckClose = spyOn(oldSocket, 'close').mockImplementation(() => {});
  let state = 'ready';
  const stopConnection = observeSyncConnection(provider, {
    ready: () => {
      state = 'ready';
    },
    connecting: () => {
      state = 'connecting';
    },
    disconnected: () => {
      state = 'offline';
    },
  });
  const stop = observeSyncRecovery(provider, browser, () => {}, 30);
  try {
    browser.document.visibilityState = 'hidden';
    provider.document.getText('body').insert(0, 'Written while asleep');
    expect(
      host.hocuspocus.documents.get('resume')!.getText('body').toString(),
    ).toBe('');
    browser.window.dispatchEvent(new Event('focus'));
    await Bun.sleep(50);
    expect(transport.webSocket).toBe(oldSocket);
    browser.document.visibilityState = 'visible';
    browser.document.dispatchEvent(new Event('visibilitychange'));
    provider.receiveStateless('not JSON');
    provider.receiveStateless(
      JSON.stringify({ type: 'saved', requestId: 'old-save' }),
    );
    await wait(() => transport.webSocket !== oldSocket && provider.isSynced);
    await wait(() => !provider.hasUnsyncedChanges);
    expect(provider.document).toBe(originalDocument);
    expect(
      host.hocuspocus.documents.get('resume')!.getText('body').toString(),
    ).toBe('Written while asleep');
    expect(state).toBe('ready');
  } finally {
    stop();
    stopConnection();
    send.mockRestore();
    stuckClose.mockRestore();
    oldSocket.close();
    await close();
  }
});

test('a healthy tab checks synchronization without replacing its connection, and cleanup removes resume listeners', async () => {
  const { provider, transport, browser, close } = await session();
  const originalSocket = transport.webSocket;
  let recovered = 0;
  const stop = observeSyncRecovery(
    provider,
    browser,
    () => {
      recovered++;
    },
    100,
  );
  try {
    browser.window.dispatchEvent(new Event('focus'));
    browser.window.dispatchEvent(new Event('pageshow'));
    await wait(() => recovered === 1);
    expect(transport.webSocket).toBe(originalSocket);
    stop();
    browser.window.dispatchEvent(new Event('online'));
    browser.document.dispatchEvent(new Event('visibilitychange'));
    await Bun.sleep(130);
    expect(recovered).toBe(1);
    expect(transport.webSocket).toBe(originalSocket);
  } finally {
    stop();
    await close();
  }
});

test('network return bypasses a long retry delay without losing the document', async () => {
  const { host, provider, transport, browser, close } = await session();
  const stop = observeSyncRecovery(provider, browser, () => {}, 1000);
  try {
    transport.configuration.delay = 60_000;
    for (const ws of host.sockets.clients) ws.terminate();
    await wait(() => transport.status === 'disconnected');
    provider.document.getText('body').insert(0, 'Offline edit');
    browser.window.dispatchEvent(new Event('online'));
    await wait(() => provider.isSynced);
    await wait(() => !provider.hasUnsyncedChanges);
    expect(
      host.hocuspocus.documents.get('resume')!.getText('body').toString(),
    ).toBe('Offline edit');
  } finally {
    stop();
    await close();
  }
});

test('closing a document during a stalled resume probe cancels its pending reconnect', async () => {
  const { provider, transport, browser, close } = await session();
  const originalSocket = transport.webSocket!;
  const send = spyOn(originalSocket, 'send').mockImplementation(() => {});
  let recovered = 0;
  const stop = observeSyncRecovery(
    provider,
    browser,
    () => {
      recovered++;
    },
    30,
  );
  try {
    browser.window.dispatchEvent(new Event('pageshow'));
    stop();
    browser.window.dispatchEvent(new Event('focus'));
    await Bun.sleep(70);
    expect(transport.webSocket).toBe(originalSocket);
    expect(recovered).toBe(0);
  } finally {
    stop();
    send.mockRestore();
    await close();
  }
});
