export function layoutAnnotations(
  items: { id: string; top: number | null; height: number }[],
) {
  const sorted = [...items].sort(
    (a, b) => (a.top ?? Infinity) - (b.top ?? Infinity),
  );
  const positions: Record<string, number> = {};
  let height = 0;
  for (const item of sorted) {
    const top = Math.max(0, height, item.top ?? height);
    positions[item.id] = top;
    height = top + item.height + 12;
  }
  return { positions, height };
}
