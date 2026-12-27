import { expect, test } from 'bun:test';

test('the published chart defaults to its matching application release', async () => {
  const chart = Bun.YAML.parse(
    await Bun.file(new URL('../charts/Chart.yaml', import.meta.url)).text(),
  ) as { version: string; appVersion: string };
  const values = Bun.YAML.parse(
    await Bun.file(new URL('../charts/values.yaml', import.meta.url)).text(),
  ) as { image: { repository: string; tag: string; digest: string } };

  expect(chart.version).toMatch(/^\d+\.\d+\.\d+$/);
  expect(chart.appVersion).toBe(chart.version);
  expect(values.image.repository).toBe('ghcr.io/michidk/schreibtisch');
  expect(values.image.tag).toBe(chart.appVersion);
  expect(values.image.digest).toBe('');
});
