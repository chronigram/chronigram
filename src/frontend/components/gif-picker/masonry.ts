type MasonryItem = {
  id: string;
  preview: {
    width: number;
    height: number;
  };
};

export function distributeMasonryColumns<T extends MasonryItem>(
  items: readonly T[],
  columnCount: number
): T[][] {
  const count =
    Number.isFinite(columnCount) && columnCount >= 1
      ? Math.floor(columnCount)
      : 1;
  const columns = Array.from({ length: count }, () => [] as T[]);
  const heights = new Array<number>(count).fill(0);
  const seen = new Set<string>();

  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);

    let target = 0;
    for (let index = 1; index < heights.length; index += 1) {
      if (heights[index]! < heights[target]!) target = index;
    }
    columns[target]!.push(item);

    const aspectRatio = item.preview.width / item.preview.height;
    const renderedHeight =
      Number.isFinite(aspectRatio) && aspectRatio > 0 ? 1 / aspectRatio : 1;
    heights[target] = (heights[target] ?? 0) + renderedHeight;
  }

  return columns;
}
