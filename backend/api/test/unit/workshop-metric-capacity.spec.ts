import { metricPlan, type MetricOptions } from '../../src/workshop-tables/metric-capacity';
import { WorkshopTablesService } from '../../src/workshop-tables/workshop-tables.module';
import { Role } from '../../src/common/security/identity';
const options: MetricOptions = { groupCount: 40, capacity: 2, spareGroups: 0, roomWidth: 25, roomDepth: 15, tableWidth: 2, tableDepth: 1,
  projectWidth: 2, projectDepth: 1, workClearance: 0.6, aisle: 1.2, wallMargin: 0.6, serviceDepth: 1.2, allowSmaller: true, smallMinWidth: 0.8, smallMinDepth: 0.6 };
const fixed = Array.from({ length: 25 }, (_, i) => `R${i + 1}`);
describe('metric room capacity with preserved benches', () => {
  it('accounts for reserved areas and reports an actual shortage instead of cramming 40 groups', () => {
    const p = metricPlan(options, fixed, ['C1', 'C2', 'C3']);
    expect(p.roomArea).toBe(375); expect(p.usableArea).toBeCloseTo(22.6 * 11.4, 8);
    expect(p.maximumGroups).toBe(27); expect(p.placedGroups).toBe(27); expect(p.unplacedGroups).toBe(13);
    expect(p.groupsPerTable).toBe(1); expect(p.fixedFurnitureFits).toBe(true);
    expect(p.placements.filter(p => p.fixedId).map(p => p.fixedId)).toEqual(fixed);
    expect(p.placements.filter(p => p.fixedId).every(p => p.tableWidth === 2 && p.tableDepth === 1)).toBe(true);
  });
  it('proposes exact smaller sizes only for projects that fit, improving residual-space capacity', () => {
    const input = { ...options, groupCount: 80, projectWidth: 0.4, projectDepth: 0.4 };
    const small = metricPlan(input, fixed, ['C1', 'C2', 'C3']), standard = metricPlan({ ...input, allowSmaller: false }, fixed);
    expect(small.maximumGroups).toBe(56); expect(standard.maximumGroups).toBe(54);
    expect(small.tableProposals).toContainEqual({ width: 0.8, depth: 0.6, count: 3, smaller: true });
    expect(small.replacedRoundTables).toBe(3); expect(small.additionalTablesNeeded).toBe(0);
    expect(small.placements.filter(p => p.fixedId)).toHaveLength(25);
    expect(standard.tableProposals.every(p => !p.smaller)).toBe(true);
  });
  it('reserves separate floor space for oversized projects and never resizes a fixed bench', () => {
    const p = metricPlan({ ...options, projectWidth: 3, projectDepth: 2 }, fixed);
    expect(p.maximumGroups).toBeLessThan(27); expect(p.unplacedGroups).toBeGreaterThan(13);
    expect(p.placements.filter(p => p.fixedId)).toHaveLength(25);
    for (const s of p.placements.filter(p => p.groups.length)) {
      expect(s.project).not.toBeNull();
      const a = s.table, b = s.project!;
      expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.depth <= b.y || b.y + b.depth <= a.y).toBe(true);
    }
  });
  it('refuses an undersized room instead of dropping fixed furniture, and preserves benches for zero groups', () => {
    const p = metricPlan({ ...options, roomWidth: 3, roomDepth: 3 }, fixed);
    expect(p.fixedFurnitureFits).toBe(false); expect(p.maximumGroups).toBe(0); expect(p.unplacedGroups).toBe(40);
    const empty = metricPlan({ ...options, groupCount: 0 }, fixed);
    expect(empty.placements.filter(p => p.fixedId)).toHaveLength(25); expect(empty.newTables).toBe(0);
    expect(empty.placements.flatMap(p => p.groups)).toEqual([]);
  });
  it.each([0, 7, 40, 200])('keeps all geometry inside the work zone and non-overlapping for %i groups', groupCount => {
    const p = metricPlan({ ...options, groupCount, projectWidth: 0.8, projectDepth: 0.6, spareGroups: 3 }, fixed);
    const z = p.workZone;
    expect(p.placements.flatMap(s => s.groups)).toHaveLength(p.placedGroups);
    expect(new Set(p.placements.flatMap(s => s.groups)).size).toBe(p.placedGroups);
    for (const s of p.placements) {
      expect(s.x).toBeGreaterThanOrEqual(z.x); expect(s.y).toBeGreaterThanOrEqual(z.y);
      expect(s.x + s.width).toBeLessThanOrEqual(z.x + z.width + 1e-8);
      expect(s.y + s.depth).toBeLessThanOrEqual(z.y + z.depth + 1e-8);
      for (const part of [s.table, ...(s.project ? [s.project] : [])]) {
        expect(part.x).toBeGreaterThanOrEqual(0); expect(part.y).toBeGreaterThanOrEqual(0);
        expect(part.x + part.width).toBeLessThanOrEqual(s.width + 1e-8); expect(part.y + part.depth).toBeLessThanOrEqual(s.depth + 1e-8);
      }
      for (const other of p.placements) if (s !== other) expect(s.x + s.width <= other.x + 1e-8 || other.x + other.width <= s.x + 1e-8 || s.y + s.depth <= other.y + 1e-8 || other.y + other.depth <= s.y + 1e-8).toBe(true);
    }
  });
  it('does not treat an empty floor as full and honors centimetre boundaries', () => {
    const p = metricPlan({ ...options, roomWidth: 4.4, roomDepth: 4.4, wallMargin: 0, aisle: 0.3, serviceDepth: 0, workClearance: 0, allowSmaller: false, groupCount: 200 });
    expect(p.fixedFurnitureFits).toBe(true); expect(p.maximumGroups).toBeGreaterThan(0);
    expect(p.spareShortfall).toBe(0);
  });
  it('reads inventory only, guards roles and refuses unbounded fixed inventory', async () => {
    const query = jest.fn().mockResolvedValue([...fixed.map(id => ({ id, shape: 'RECT' })), { id: 'C1', shape: 'ROUND' }]);
    const service = new WorkshopTablesService({ $queryRaw: query } as never), actor = { id: 'manager', role: Role.WORKSHOP_MANAGER } as never;
    const p = await service.metricSandbox(actor, options);
    expect(p.fixedTableCount).toBe(25); expect(p.currentTables).toBe(26); expect(query.mock.calls[0][0].join('')).not.toMatch(/INSERT|UPDATE|DELETE/);
    await expect(service.metricSandbox({ id: 'student', role: Role.STUDENT } as never, options)).rejects.toMatchObject({ status: 403 });
    query.mockResolvedValue(Array.from({ length: 201 }, (_, i) => ({ id: String(i), shape: 'RECT' })));
    await expect(service.metricSandbox(actor, options)).rejects.toMatchObject({ status: 400 });
  });
});
