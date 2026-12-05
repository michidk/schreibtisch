import { useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from 'next-themes';
import { TooltipProvider } from './ui/tooltip';
import { useViewportHeight } from '../lib/use-viewport-height';
import { migrateBrowserStorage } from '../lib/legacy-brand';

export function ApplicationProviders({ children }: { children: ReactNode }) {
  useViewportHeight();
  const [query] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        migrateBrowserStorage(window.localStorage);
      } catch {}
    }
    return new QueryClient({
      defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true } },
    });
  });
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      storageKey="schreibtisch.theme"
      enableSystem
      disableTransitionOnChange
    >
      <QueryClientProvider client={query}>
        <TooltipProvider>{children}</TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
