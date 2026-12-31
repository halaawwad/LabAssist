import { WorkshopTablesService, WorkshopTablesController } from '../../src/workshop-tables/workshop-tables.module';
import { Role } from '../../src/common/security/identity';
const actor = { id: 'manager', role: Role.WORKSHOP_MANAGER } as never;
describe('read-only group-count sandbox', () => {
  const query = jest.fn();
  const service = new WorkshopTablesService({ $queryRaw: query } as never);
  beforeEach(() => query.mockReset());
  it('numbers synthetic groups and uses existing table capacities without real students', async () => {
    query.mockResolvedValue([{ id: 'a', shape: 'RECT', capacity: 2, geometry: { cx: 350, cy: 250, w: 140, h: 70 }, occupants: [] }]);
    const plan = await service.sandbox(actor, { groupCount: 3, capacity: 2, spareGroups: 0, layout: 'CURRENT' });
    expect(plan.mode).toBe('simulation'); expect(plan.groupCount).toBe(3); expect(plan.additions).toHaveLength(1);
    expect(plan.assignments.map(a => a.name)).toEqual(['#1', '#2', '#3']);
    expect(plan.options.termId).toBe('simulation-only'); expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][0].join('')).not.toMatch(/INSERT|UPDATE|DELETE|project_students/);
  });
  it('starts from an empty arrangement without inheriting actual tables or bookings', async () => {
    query.mockResolvedValue([{ geometry: {} }]);
    const dto = { groupCount: 6, capacity: 2, spareGroups: 0, layout: 'NEW' as const };
    const plan = await new WorkshopTablesController(service).sandbox({ actor }, dto);
    expect(plan.currentTableCount).toBe(0); expect(plan.proposedTableCount).toBe(3); expect(plan.unplaced).toEqual([]);
    expect((await service.sandbox(actor, { ...dto, groupCount: 200 })).unplaced.length).toBeGreaterThan(0);
  });
  it('rejects non-managers before reading and reports invalid current geometry', async () => {
    const dto = { groupCount: 1, capacity: 1, spareGroups: 0, layout: 'CURRENT' as const };
    await expect(service.sandbox({ id: 'student', role: Role.STUDENT } as never, dto)).rejects.toMatchObject({ status: 403 });
    expect(query).not.toHaveBeenCalled();
    query.mockResolvedValue([{ id: 'bad', capacity: 1, occupants: [], geometry: {} }]);
    await expect(service.sandbox(actor, dto)).rejects.toMatchObject({ status: 409 });
  });
});
