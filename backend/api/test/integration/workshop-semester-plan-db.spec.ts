import '../../src/config/environment';
import { PrismaClient } from '@prisma/client';
import { WorkshopTablesService } from '../../src/workshop-tables/workshop-tables.module';
import { Role } from '../../src/common/security/identity';
import { attendanceFixture } from './attendance-fixture';

describe('semester plan PostgreSQL approval', () => {
  const db = new PrismaClient();
  afterAll(() => db.$disconnect());
  it('previews read-only, rejects stale approvals, applies atomically and preserves other terms', async () => {
    if (!process.env.DATABASE_URL || !new URL(process.env.DATABASE_URL).pathname.endsWith('_test')) throw Error('Isolated test database required');
    const rollback = new Error('ROLLBACK planner fixture');
    await expect(db.$transaction(async tx => {
      const f = await attendanceFixture(tx);
      // Older synthetic fixtures deliberately used {} geometry. Normalize them
      // only within this rolled-back test transaction, never in application code.
      await tx.$executeRaw`UPDATE labassist_student.workshop_tables SET geometry='{"cx":350,"cy":250,"w":140,"h":70}'::jsonb WHERE deleted_at IS NULL AND NOT (geometry ?& ARRAY['cx','cy','w','h'])`;
      const service = new WorkshopTablesService({ $transaction: (fn: (client: typeof tx) => unknown) => fn(tx) } as never);
      const actor = { id: f.manager, role: Role.WORKSHOP_MANAGER } as never;
      const dto = { termId: f.term, capacity: 2, spareGroups: 1 };
      const state = () => tx.$queryRaw`SELECT (SELECT count(*)::int FROM labassist_student.workshop_tables WHERE deleted_at IS NULL) tables,(SELECT count(*)::int FROM labassist_student.workshop_table_history) history`;
      const before = await state();
      const preview = await service.plan(actor, dto);
      expect(preview.groupCount).toBe(1); expect(await state()).toEqual(before);
      await expect(service.plan({ id: f.students[0], role: Role.STUDENT } as never, dto)).rejects.toMatchObject({ status: 403 });
      await expect(service.plan(actor, dto, { ...dto, snapshot: 'stale', approved: true })).rejects.toMatchObject({ status: 409 });
      expect(await state()).toEqual(before);
      const otherAssignments = await tx.$queryRaw`SELECT project_id,table_id,revision FROM labassist_student.workshop_table_assignments WHERE term_id<>${f.term}::uuid ORDER BY project_id`;
      await service.plan(actor, dto, { ...dto, snapshot: preview.snapshot, approved: true });
      const assignment = await tx.$queryRaw<{ table_id: string }[]>`SELECT table_id FROM labassist_student.workshop_table_assignments WHERE project_id=${f.project}::uuid AND released_at IS NULL`;
      expect(assignment[0].table_id).toBe(preview.assignments[0].tableId);
      expect(await tx.$queryRaw`SELECT project_id,table_id,revision FROM labassist_student.workshop_table_assignments WHERE term_id<>${f.term}::uuid ORDER BY project_id`).toEqual(otherAssignments);
      await expect(service.plan(actor, dto, { ...dto, snapshot: preview.snapshot, approved: true })).rejects.toMatchObject({ status: 409 });
      expect((await service.plan(actor, dto)).assignments).toHaveLength(0);
      throw rollback;
    }, { timeout: 30000 })).rejects.toBe(rollback);
  }, 45000);
});
