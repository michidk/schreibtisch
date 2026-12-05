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
    {
      name: 'demo-platform',
      enforce: 'pre',
      resolveId(source, importer) {
        if (!importer || !source.startsWith('.')) return;
        const path = resolve(importer.split('?')[0]!, '..', source).replace(
          /\\/g,
          '/',
        );
        const replacements: Record<string, string> = {
          '/src/routes/__root': 'root.tsx',
          '/src/platform/editor-session': 'editor-session.ts',
          '/src/platform/notice': 'notice.tsx',
          '/src/platform/asset-url': 'asset-url.ts',
          '/src/lib/use-server-updates': 'server-updates.ts',
          '/src/components/action-tooltip': 'action-tooltip.tsx',
        };
        for (const [suffix, target] of Object.entries(replacements)) {
          if (path.endsWith(suffix))
            return resolve(import.meta.dirname, target);
        }
      },
    },
    tailwindcss(),
    react(),
    {
      name: 'enforce-demo-boundary',
      generateBundle() {
        const modules = [...this.getModuleIds()];
        for (const required of [
          '/src/routes/-components/writing-app.tsx',
          '/src/routes/-components/editor.tsx',
          '/src/routes/settings/-components/global-settings.tsx',
        ]) {
          if (!modules.some((id) => id.endsWith(required)))
            this.error(
              `Demo must include the actual app component: ${required}`,
            );
        }
        if (
          modules.some(
            (id) =>
              id.endsWith('/src/platform/editor-session.ts') ||
              id.endsWith('/src/lib/use-server-updates.ts'),
          )
        )
          this.error('The demo included the production network session');
        for (const id of modules) {
          if (
            /\/src\/server\/(?!db\/schema)/.test(id) ||
            /\/@ai-sdk\/(openai|anthropic)\//.test(id)
          )
            this.error(
              `The demo imported a server runtime or AI provider module: ${id}`,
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
