export type TableGeometry = { cx: number; cy: number; w: number; h: number; metricRoom?: boolean };
export type TableLayout = { geometry: TableGeometry };

// The floor artwork and table sizes are the same pixels used by the existing map.
export const originalFloor = { width: 1496, height: 954 };
export const tableDimensions = { RECT: { w: 140, h: 70 }, ROUND: { w: 122, h: 122 } } as const;
// Conservative interior of the existing artwork, excluding walls, cabinets,
// entrances, and the furniture along the top and bottom walls.
export const placementArea = { left: 200, top: 180, right: 1300, bottom: 680 };

/** Place furniture inside the usable room, leaving room for chairs and paths. */
export function nextTableGeometry(tables: TableLayout[], shape: keyof typeof tableDimensions, clearanceUnits = 1): TableGeometry {
  if (!Number.isFinite(clearanceUnits) || clearanceUnits <= 0) throw new Error("Positive relative clearance required");
  const gap = tableDimensions.RECT.h * clearanceUnits;
  const { w, h } = tableDimensions[shape];
  if (w + 2 * gap > placementArea.right - placementArea.left) throw new Error("Relative clearance exceeds the layout width");
  for (const { geometry: g } of tables) {
    if (!g || ![g.cx, g.cy, g.w, g.h].every(Number.isFinite) || g.w <= 0 || g.h <= 0) throw new Error("Existing table geometry is incomplete");
  }
  const step = tableDimensions.RECT.h / 4;
  for (let cy = placementArea.top + gap / 2 + h / 2; cy + h / 2 + gap / 2 <= placementArea.bottom; cy += step) {
    for (let cx = placementArea.left + gap / 2 + w / 2; cx + w / 2 + gap / 2 <= placementArea.right; cx += step) {
      const overlaps = tables.some(({ geometry: g }) => Math.abs(cx - g.cx) < (w + g.w) / 2 + gap && Math.abs(cy - g.cy) < (h + g.h) / 2 + gap);
      if (!overlaps) return { cx, cy, w, h };
    }
  }
  throw new Error("No available space in the workshop");
}

/** Prefer the existing arrangement; if necessary, move at most one clear table by one small step. */
export function planTablePlacement<T extends TableLayout>(tables: T[], shape: keyof typeof tableDimensions): { geometry: TableGeometry; moved?: { index: number; geometry: TableGeometry } } {
  try { return { geometry: nextTableGeometry(tables, shape) }; } catch (error) {
    if (!(error instanceof Error) || error.message !== "No available space in the workshop") throw error;
  }
  const step = tableDimensions.RECT.h / 4;
  const gap = tableDimensions.RECT.h;
  for (let index = 0; index < tables.length; index++) {
    const old = tables[index].geometry;
    for (const [dx, dy] of [[-step, 0], [step, 0], [0, -step], [0, step]]) {
      const moved = { ...old, cx: old.cx + dx, cy: old.cy + dy };
      if (moved.cx - moved.w / 2 - gap / 2 < placementArea.left || moved.cx + moved.w / 2 + gap / 2 > placementArea.right || moved.cy - moved.h / 2 - gap / 2 < placementArea.top || moved.cy + moved.h / 2 + gap / 2 > placementArea.bottom) continue;
      if (tables.some((other, i) => i !== index && Math.abs(moved.cx - other.geometry.cx) < (moved.w + other.geometry.w) / 2 + gap && Math.abs(moved.cy - other.geometry.cy) < (moved.h + other.geometry.h) / 2 + gap)) continue;
      const adjusted = tables.map((table, i) => i === index ? { ...table, geometry: moved } : table);
      try { return { geometry: nextTableGeometry(adjusted, shape), moved: { index, geometry: moved } }; } catch (error) {
        if (!(error instanceof Error) || error.message !== "No available space in the workshop") throw error;
      }
    }
  }
  throw new Error("No available space in the workshop");
}
