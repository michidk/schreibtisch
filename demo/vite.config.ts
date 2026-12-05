import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { resolve } from 'node:path';

export default defineConfig({
  root: resolve(import.meta.dirname),
  base: '/schreibtisch/',
  envDir: false,
  resolve: { tsconfigPaths: true },
  plugins: [
    tailwindcss(),
    react(),
    {
      name: 'enforce-demo-boundary',
      generateBundle() {
        for (const id of this.getModuleIds()) {
          if (
            /\/src\/server\//.test(id) ||
            /\/(@hocuspocus|@ai-sdk|y-indexeddb)\//.test(id)
          )
            this.error(
              `The demo imported a server or persistence module: ${id}`,
            );
        }
      },
    },
  ],
  build: {
    outDir: resolve(import.meta.dirname, '../dist-demo'),
    emptyOutDir: true,
  },
});
