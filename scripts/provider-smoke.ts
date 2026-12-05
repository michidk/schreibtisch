import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { createRuntime } from '../src/server/api';
import { runs, conversations } from '../src/server/db/schema';
import { eq } from 'drizzle-orm';
const config = z
  .object({
    model_provider: z.string(),
    model_providers: z.record(
      z.string(),
      z.object({ env_key: z.string(), base_url: z.string() }),
    ),
  })
  .parse(
    Bun.TOML.parse(readFileSync(join(homedir(), '.codex/config.toml'), 'utf8')),
  );
const provider = config.model_providers[config.model_provider]!;
process.env.AI_API_KEY = process.env[provider.env_key];
process.env.AI_BASE_URL = provider.base_url;
const runtime = createRuntime(':memory:');
const d = runtime.store.createDocument('Provider check');
const c = {
  id: crypto.randomUUID(),
  documentId: d.id,
  title: 'Smoke',
  createdAt: Date.now(),
};
runtime.store.db.insert(conversations).values(c).run();
const { createAI } = await import('../src/server/ai');
const ai = createAI(runtime.store, runtime.sync, '.data');
try {
  const run = ai.enqueue(
    c.id,
    'Use setMetadata to set the key smoke_test to passed. Then reply with exactly: Provider works.',
  );
  for (let i = 0; i < 180; i++) {
    await Bun.sleep(500);
    const current = runtime.store.db
      .select()
      .from(runs)
      .where(eq(runs.id, run.id))
      .get()!;
    if (['completed', 'failed', 'cancelled'].includes(current.status)) {
      console.log(
        JSON.stringify({
          status: current.status,
          output: current.output,
          error: current.error,
          metadata: runtime.store.getDocument(d.id).metadata,
        }),
      );
      if (
        current.status !== 'completed' ||
        JSON.stringify(runtime.store.getDocument(d.id).metadata.smoke_test) !==
          JSON.stringify({ type: 'text', value: 'passed' })
      )
        process.exitCode = 1;
      break;
    }
  }
  const response = await ai.complete(
    d.id,
    'I keep coming back to this idea because',
    '',
    new AbortController().signal,
  );
  console.log('completion:', await response.text());
} finally {
  await ai.close();
  await runtime.close();
}
