import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

export async function launch(mode: 'dev' | 'start') {
  let key = process.env.AI_API_KEY,
    baseURL = process.env.AI_BASE_URL;
  if (!key && process.env.CODEX_PROVIDER !== 'false') {
    const authPath = join(homedir(), '.codex/auth.json');
    if (existsSync(authPath)) {
      const auth: unknown = JSON.parse(readFileSync(authPath, 'utf8'));
      if (
        auth &&
        typeof auth === 'object' &&
        'OPENAI_API_KEY' in auth &&
        typeof auth.OPENAI_API_KEY === 'string'
      )
        key = auth.OPENAI_API_KEY;
    }
    const configPath = join(homedir(), '.codex/config.toml');
    if (existsSync(configPath)) {
      const config = z
        .object({
          model_provider: z.string().optional(),
          model_providers: z
            .record(
              z.string(),
              z.object({
                env_key: z.string().optional(),
                base_url: z.string().optional(),
              }),
            )
            .optional(),
        })
        .parse(Bun.TOML.parse(readFileSync(configPath, 'utf8')));
      const providerName = config.model_provider;
      if (
        typeof providerName === 'string' &&
        config.model_providers &&
        typeof config.model_providers === 'object'
      ) {
        const provider = Reflect.get(config.model_providers, providerName);
        if (provider && typeof provider === 'object') {
          if (!key && typeof provider.env_key === 'string')
            key = process.env[provider.env_key];
          if (!baseURL && typeof provider.base_url === 'string')
            baseURL = provider.base_url;
        }
      }
    }
  }
  const managed = process.env.VIBEPOD_PREVIEW === '1';
  if (!managed && !process.env.UPSTREAM_TOKEN)
    throw new Error(
      'Set UPSTREAM_TOKEN and place the app behind Hodor, or use a managed VibePod preview.',
    );
  const env = {
    ...process.env,
    APP_PORT: process.env.PORT ?? process.env.APP_PORT ?? '3000',
    AUTH_MODE: managed ? 'managed-preview' : 'header',
    AI_API_KEY: key,
    AI_BASE_URL: baseURL,
  };
  const app = Bun.spawn(
    ['bun', mode === 'dev' ? 'scripts/web.ts' : 'scripts/production.ts'],
    { env, stdout: 'inherit', stderr: 'inherit' },
  );
  const stop = () => app.kill();
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  process.exitCode = await app.exited;
}
