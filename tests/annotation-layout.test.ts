import { test, expect } from 'bun:test';
import { layoutAnnotations } from '../src/modules/documents/annotation-layout';

test('annotations follow passage order, avoid overlapping cards, and retain detached notes', () => {
  const layout = layoutAnnotations([
    { id: 'later', top: 200, height: 100 },
    { id: 'removed', top: null, height: 80 },
    { id: 'first', top: 20, height: 180 },
    { id: 'overlapping', top: 20, height: 60 },
  ]);
  expect(layout.positions).toEqual({
    first: 20,
    overlapping: 212,
    later: 284,
    removed: 396,
  });
  expect(layout.height).toBe(488);
  expect(layoutAnnotations([])).toEqual({ positions: {}, height: 0 });
});
