import { expect, test } from 'bun:test';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { createSyncHost } from '../../src/server/sync-host';
import { observeSyncConnection } from '../../src/modules/documents/sync-connection';

test('a delayed document handshake retries saving after the socket has connected', async () => {
  let release: () => void = () => {};
  const loaded = new Promise<void>((resolve) => {
    release = resolve;
  });
  const host = createSyncHost({
    onLoadDocument: async () => {
      await loaded;
    },
  });
  await host.listen(0);
  const provider = new HocuspocusProvider({
    url: host.webSocketURL,
    name: 'delayed',
  });
  let state = '';
  let ready = 0;
  const stop = observeSyncConnection(provider, {
    ready: () => {
      ready++;
      state = 'ready';
    },
    connecting: () => {
      state = 'connecting';
    },
    disconnected: () => {
      state = 'offline';
    },
  });
  const wait = async (condition: () => boolean) => {
    const deadline = Date.now() + 3000;
    while (!condition()) {
      if (Date.now() > deadline) throw new Error('Connection timed out');
      await Bun.sleep(10);
    }
  };
  try {
    await wait(
      () => provider.configuration.websocketProvider.status === 'connected',
    );
    await Bun.sleep(750);
    expect(provider.isSynced).toBe(false);
    expect(state).toBe('connecting');
    expect(ready).toBe(0);
    release();
    await wait(() => state === 'ready');
    expect(provider.isSynced).toBe(true);
    stop();
    let alreadySynced = false;
    const stopLate = observeSyncConnection(provider, {
      ready: () => {
        alreadySynced = true;
      },
      connecting: () => {},
      disconnected: () => {},
    });
    expect(alreadySynced).toBe(true);
    stopLate();
  } finally {
    release();
    stop();
    provider.destroy();
    provider.configuration.websocketProvider.destroy();
    await host.destroy();
  }
});
