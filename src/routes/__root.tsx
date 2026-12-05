import { useViewportHeight } from '../lib/use-viewport-height';
import { migrateBrowserStorage } from '../lib/legacy-brand';
import { createRootRoute, HeadContent, Scripts } from '@tanstack/react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { TooltipProvider } from '../components/ui/tooltip';
import { ThemeProvider } from 'next-themes';
import css from '../styles.css?url';
export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      {
        name: 'viewport',
        content:
          'width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content',
      },
      { title: 'Schreibtisch' },
    ],
    links: [{ rel: 'stylesheet', href: css }],
  }),
  shellComponent: Shell,
});
function Shell({ children }: { children: ReactNode }) {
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
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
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
        <Scripts />
      </body>
    </html>
  );
}
