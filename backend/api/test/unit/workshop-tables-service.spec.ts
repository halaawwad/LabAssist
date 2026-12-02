import { WorkshopTablesController, WorkshopTablesService } from '../../src/workshop-tables/workshop-tables.module';
import { Role } from '../../src/common/security/identity';

const manager = { id: 'manager', role: Role.WORKSHOP_MANAGER } as never;
const student = { id: 'student', role: Role.STUDENT } as never;
const dto = { projectId: 'project', tableId: 'table', expectedRevision: 0 };
const blocked = [{ id: 'wall', geometry: { cx: 750, cy: 430, w: 1100, h: 500 } }];
const points = [[405,460],[527.5,442.5],[947.5,267.5],[1017.5,547.5],[825,320],[685,285],[440,337.5],[562.5,267.5],[877.5,267.5],[1157.5,285],[387.5,547.5],[615,565],[527.5,477.5],[807.5,337.5]];

describe('workshop table service boundaries', () => {
  const query = jest.fn();
  const execute = jest.fn();
  const db: { $queryRaw: typeof query; $executeRaw: typeof execute; $transaction: jest.Mock } = { $queryRaw: query, $executeRaw: execute, $transaction: jest.fn() };
  db.$transaction.mockImplementation(async (fn: (tx: typeof db) => Promise<unknown>) => fn(db));
  const service = new WorkshopTablesService(db as never);
  beforeEach(() => { jest.clearAllMocks(); query.mockReset(); execute.mockReset(); });

  it('places a new table without moving existing furniture when there is space', async () => {
    query.mockResolvedValueOnce([]);
    const created = await service.create(manager, { shape: 'ROUND', capacity: 2 });
    expect(created).toMatchObject({ shape: 'ROUND', capacity: 2, geometry: { w: 122, h: 122 } });
    expect(execute).toHaveBeenCalledTimes(2);
    await expect(service.create(student, { shape: 'RECT', capacity: 1 })).rejects.toMatchObject({ status: 403 });
  });

  it('updates the one adjusted neighbor in the same transaction as the insert', async () => {
    query.mockResolvedValueOnce(points.map(([cx, cy], i) => ({ id: `t${i}`, geometry: { cx, cy, w: 140, h: 70 } })));
    const created = await service.create(manager, { shape: 'RECT', capacity: 1 });
    expect(created.geometry).toEqual({ cx: 1040, cy: 425, w: 140, h: 70 });
    expect(execute).toHaveBeenCalledTimes(3);
    expect(execute.mock.calls[1]).toContain('t3');
    expect(String(execute.mock.calls[1][1])).toContain('"cy":565');
  });

  it('rejects full rooms and invalid existing geometry without inserting', async () => {
    query.mockResolvedValueOnce(blocked).mockResolvedValueOnce([{ id: 'bad', geometry: {} }]);
    await expect(service.create(manager, { shape: 'RECT', capacity: 1 })).rejects.toThrow(/No available space/);
    await expect(service.create(manager, { shape: 'RECT', capacity: 1 })).rejects.toThrow(/geometry is incomplete/);
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['revision conflict', 409], ['capacity exceeded', 409], ['manager required', 400], ['cannot remove', 400],
  ])('maps database %s to HTTP %i', async (message, status) => {
    query.mockRejectedValueOnce({ meta: { message } });
    await expect(service.assign(manager, dto)).rejects.toMatchObject({ status });
  });

  it('propagates unknown errors and translates failures for release, swap, capacity and deletion', async () => {
    const unknown = new Error('connection lost');
    query.mockRejectedValueOnce(unknown);
    await expect(service.assign(manager, dto)).rejects.toBe(unknown);
    for (const operation of [
      () => service.release(manager, { projectId: 'p', expectedRevision: 0 }),
      () => service.swap(manager, { firstProjectId: 'a', secondProjectId: 'b', firstRevision: 0, secondRevision: 0 }),
      () => service.capacity(manager, 't', 1), () => service.remove(manager, 't'),
    ]) {
      query.mockRejectedValueOnce({ meta: { message: 'capacity exceeded' } });
      await expect(operation()).rejects.toMatchObject({ status: 409 });
    }
  });

  it('handles missing tables, successful swaps and authorization', async () => {
    query.mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    await expect(service.capacity(manager, 'missing', 1)).rejects.toMatchObject({ status: 404 });
    await expect(service.remove(manager, 'missing')).rejects.toMatchObject({ status: 404 });
    await expect(service.swap(manager, { firstProjectId: 'a', secondProjectId: 'b', firstRevision: 0, secondRevision: 0 })).resolves.toEqual({ swapped: true });
    await expect(service.swap(student, { firstProjectId: 'a', secondProjectId: 'b', firstRevision: 0, secondRevision: 0 })).rejects.toMatchObject({ status: 403 });
  });

  it('rejects duplicate and stale clearance revisions and translates database errors', async () => {
    const assignments = [{ projectId: 'p', expectedRevision: 1 }];
    query.mockResolvedValueOnce([{ projectId: 'p', revision: 0 }]).mockResolvedValueOnce([{ projectId: 'p', revision: 1 }]);
    await expect(service.releaseAll(manager, { termId: 'term', assignments })).rejects.toMatchObject({ status: 409 });
    await expect(service.releaseAll(manager, { termId: 'term', assignments: [...assignments, ...assignments] })).rejects.toMatchObject({ status: 409 });
    query.mockRejectedValueOnce({ meta: { message: 'capacity exceeded' } });
    await expect(service.releaseAll(manager, { termId: 'term', assignments })).rejects.toMatchObject({ status: 409 });
  });
});

describe('workshop table HTTP controller', () => {
  it('passes authenticated actors and validated arguments to each operation', () => {
    const names = ['map','terms','projects','clearance','history','assign','release','swap','releaseAll','create','capacity','remove'] as const;
    const service = Object.fromEntries(names.map(name => [name, jest.fn().mockReturnValue(name)]));
    const controller = new WorkshopTablesController(service as never);
    const req = { actor: manager };
    for (const name of names) {
      const args = name === 'capacity' ? [req, 'table', { capacity: 2 }] : ['map','terms'].includes(name) ? [req] : [req, ['projects','clearance','history','remove'].includes(name) ? 'id' : dto];
      expect((controller[name] as (...args: never[]) => unknown)(...args as never[])).toBe(name);
      expect(service[name]).toHaveBeenCalledWith(manager, ...args.slice(1).map(value => name === 'capacity' && typeof value === 'object' ? 2 : value));
    }
  });
});
