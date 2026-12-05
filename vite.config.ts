import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
export default defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [
    {
      name: 'production-boundary',
      generateBundle() {
        for (const id of this.getModuleIds()) {
          if (id.startsWith(resolve(import.meta.dirname, 'demo') + '/'))
            this.error(`Production imported a demo module: ${id}`);
        }
      },
    },
    tailwindcss(),
    tanstackStart({
      spa: {
        enabled: true,
        prerender: { outputPath: '/index.html', crawlLinks: false },
      },
    }),
    react(),
  ],
  server: { allowedHosts: true },
});
