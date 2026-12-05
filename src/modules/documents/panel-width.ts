export type PanelSide = 'left' | 'right';

export const panelSizes = {
  left: { min: 190, max: 360, initial: 232, viewportShare: 0.26 },
  right: { min: 240, max: 1200, initial: 370, viewportShare: 0.75 },
};

export function panelWidthLimits(
  side: PanelSide,
  viewportWidth: number,
): { min: number; max: number } {
  const size = panelSizes[side];
  return {
    min: size.min,
    max: Math.max(
      size.min,
      Math.min(
        size.max,
        Math.floor(viewportWidth * size.viewportShare),
        side === 'right'
          ? viewportWidth - panelWidthLimits('left', viewportWidth).max - 320
          : Infinity,
      ),
    ),
  };
}

export function clampPanelWidth(
  side: PanelSide,
  value: number,
  viewportWidth: number,
) {
  const { min, max } = panelWidthLimits(side, viewportWidth);
  return Math.min(
    max,
    Math.max(min, Number.isFinite(value) ? value : panelSizes[side].initial),
  );
}
