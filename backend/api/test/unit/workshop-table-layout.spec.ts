import { nextTableGeometry, placementArea, planTablePlacement } from '../../src/workshop-tables/table-layout';

describe('workshop table placement', () => {
  it('places mixed tables inside the room with relative clearance', () => {
    const tables: { geometry: ReturnType<typeof nextTableGeometry> }[] = [];
    for (let i = 0; i < 5; i++) {
      const next = nextTableGeometry(tables, i % 2 ? 'ROUND' : 'RECT');
      expect(next.cx - next.w / 2).toBeGreaterThanOrEqual(placementArea.left);
      expect(next.cx + next.w / 2).toBeLessThanOrEqual(placementArea.right);
      expect(next.cy - next.h / 2).toBeGreaterThanOrEqual(placementArea.top);
      expect(next.cy + next.h / 2).toBeLessThanOrEqual(placementArea.bottom);
      for (const { geometry: old } of tables) {
        const apartX = Math.abs(next.cx - old.cx) >= (next.w + old.w) / 2 + 70;
        const apartY = Math.abs(next.cy - old.cy) >= (next.h + old.h) / 2 + 70;
        expect(apartX || apartY).toBe(true);
      }
      tables.push({ geometry: next });
    }
  });

  it('rejects invalid or impossible geometry instead of looping or guessing', () => {
    expect(() => nextTableGeometry([{ geometry: { cx: 0, cy: 0, w: 0, h: 1 } }], 'RECT')).toThrow();
    expect(() => nextTableGeometry([], 'RECT', 100)).toThrow();
    expect(() => nextTableGeometry([{ geometry: { cx: 750, cy: 430, w: 1100, h: 500 } }], 'ROUND')).toThrow(/No available space in the workshop/);
  });

  it('makes one small safe adjustment only when it opens a placement', () => {
    const points = [[405,460],[527.5,442.5],[947.5,267.5],[1017.5,547.5],[825,320],[685,285],[440,337.5],[562.5,267.5],[877.5,267.5],[1157.5,285],[387.5,547.5],[615,565],[527.5,477.5],[807.5,337.5]];
    const tables = points.map(([cx, cy]) => ({ geometry: { cx, cy, w: 140, h: 70 } }));
    expect(() => nextTableGeometry(tables, 'RECT')).toThrow(/No available space/);
    const plan = planTablePlacement(tables, 'RECT');
    expect(plan.moved).toEqual({ index: 3, geometry: { cx: 1017.5, cy: 565, w: 140, h: 70 } });
    expect(plan.geometry).toEqual({ cx: 1040, cy: 425, w: 140, h: 70 });
    expect(tables[3].geometry.cy).toBe(547.5);
  });

  it('never shifts tables when space is already available or the room is blocked', () => {
    expect(planTablePlacement([], 'ROUND').moved).toBeUndefined();
    expect(() => planTablePlacement([{ geometry: { cx: 750, cy: 430, w: 1100, h: 500 } }], 'ROUND')).toThrow(/No available space/);
  });
});
