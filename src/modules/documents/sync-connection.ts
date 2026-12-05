import type { HocuspocusProvider } from '@hocuspocus/provider';

/** A connected socket still needs its document handshake before it can save. */
export function observeSyncConnection(
  provider: HocuspocusProvider,
  callbacks: {
    ready: () => void;
    disconnected: () => void;
    connecting: () => void;
  },
) {
  const synced = () => callbacks.ready();
  const status = ({ status }: { status: string }) => {
    if (status === 'connected') {
      if (provider.isSynced) callbacks.ready();
      else callbacks.connecting();
    } else {
      callbacks.disconnected();
      if (status === 'connecting') callbacks.connecting();
    }
  };
  provider.on('synced', synced);
  provider.on('status', status);
  if (provider.isSynced) callbacks.ready();
  else callbacks.connecting();
  return () => {
    provider.off('synced', synced);
    provider.off('status', status);
  };
}
