import { test, expect } from 'bun:test';
import {
  clampPanelWidth,
  panelWidthLimits,
} from '../src/modules/documents/panel-width';

test('sidebar resizing respects minimum and maximum widths', () => {
  expect(clampPanelWidth('left', 50, 1920)).toBe(190);
  expect(clampPanelWidth('right', 50, 1920)).toBe(240);
  expect(clampPanelWidth('left', 1000, 1920)).toBe(360);
  expect(clampPanelWidth('right', 2000, 1920)).toBe(1200);
  expect(clampPanelWidth('right', 480, 1920)).toBe(480);
  expect(clampPanelWidth('right', NaN, 1920)).toBe(370);
});

test('both sidebars leave writing space at every supported desktop width', () => {
  for (const viewport of [1024, 1100, 1280, 1440, 1920, 2560]) {
    const left = panelWidthLimits('left', viewport);
    const right = panelWidthLimits('right', viewport);
    expect(viewport - left.max - right.max).toBeGreaterThanOrEqual(320);
    expect(left.max).toBeGreaterThanOrEqual(left.min);
    expect(right.max).toBeGreaterThanOrEqual(right.min);
  }
  expect(clampPanelWidth('right', 1200, 1024)).toBe(438);
});

test('right sidebar supports a wider range on large displays', () => {
  expect(clampPanelWidth('right', 240, 1440)).toBe(240);
  expect(clampPanelWidth('right', 900, 1920)).toBe(900);
  expect(clampPanelWidth('right', 2000, 2560)).toBe(1200);
});
