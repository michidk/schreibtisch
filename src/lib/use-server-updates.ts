import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';

export function useServerUpdates() {
  const client = useQueryClient();
  useEffect(() => {
    const events = new EventSource('/api/events');
    events.onmessage = () => {
      void client.invalidateQueries();
    };
    return () => events.close();
  }, [client]);
}
