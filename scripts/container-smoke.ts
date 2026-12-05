import { z } from 'zod';

const base = 'http://127.0.0.1:3210';
const headers = {
  'x-schreibtisch-gate': 'container-ci-token',
  'content-type': 'application/json',
};
async function ready() {
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      if (
        (
          await fetch(`${base}/api/health`, {
            signal: AbortSignal.timeout(2000),
          })
        ).ok
      )
        return;
    } catch {}
    await Bun.sleep(500);
  }
  throw new Error('Container failed its health check');
}
await ready();
const html = await fetch(base);
if (!html.ok || !(await html.text()).includes('Schreibtisch'))
  throw new Error('Container did not serve production HTML');
if ((await fetch(`${base}/api/project-index`)).status !== 401)
  throw new Error('Unauthenticated API request was not rejected');
const created = await fetch(`${base}/api/documents`, {
  method: 'POST',
  headers,
  body: JSON.stringify({ title: 'Container persistence check' }),
});
if (!created.ok) throw new Error(`Document creation failed: ${created.status}`);
const document = z.object({ id: z.string() }).parse(await created.json());
const deepLink = await fetch(`${base}/documents/${document.id}/settings`);
if (!deepLink.ok || !(await deepLink.text()).includes('Schreibtisch'))
  throw new Error('Container did not serve a client-side route');
const restart = Bun.spawn(['docker', 'restart', 'schreibtisch-ci'], {
  stdout: 'inherit',
  stderr: 'inherit',
});
if ((await restart.exited) !== 0)
  throw new Error('Could not restart container');
await ready();
const saved = await fetch(`${base}/api/documents/${document.id}`, { headers });
if (!saved.ok) throw new Error('Document did not survive container restart');
const persisted = z
  .object({ title: z.literal('Container persistence check') })
  .parse(await saved.json());
console.log(
  `Container smoke passed: production HTML, deep links, API authentication, SQLite writes and restart persistence (${persisted.title}).`,
);
