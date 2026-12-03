import "../../src/config/environment";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { attendanceFixture } from "./attendance-fixture";
import { Role } from "../../src/common/security/identity";
import { WorkshopTablesService } from "../../src/workshop-tables/workshop-tables.module";

describe("workshop table PostgreSQL", () => {
  const db = new PrismaClient();
  afterAll(async () => { await db.$disconnect(); });
  it("serializes competing allocations to a capacity-one table", async () => {
    if (!process.env.DATABASE_URL?.includes("_test")) throw new Error("Isolated test database required");
    const fixture = await db.$transaction(async tx => {
      const a = await attendanceFixture(tx), b = await attendanceFixture(tx);
      const table = `concurrency-${randomUUID()}`, targetA = `concurrency-${randomUUID()}`, targetB = `concurrency-${randomUUID()}`;
      await tx.$executeRaw`INSERT INTO labassist_student.workshop_tables(id,shape,team_capacity,geometry) VALUES(${table},'RECT',1,'{"cx":300,"cy":250,"w":140,"h":70}'::jsonb),(${targetA},'RECT',1,'{"cx":510,"cy":250,"w":140,"h":70}'::jsonb),(${targetB},'RECT',1,'{"cx":720,"cy":250,"w":140,"h":70}'::jsonb)`;
      return { a, b, table, targetA, targetB };
    }, { timeout: 30000 });
    const assign = (project: string) => db.$transaction(async tx => {
      await tx.$queryRaw`SELECT labassist_student.assign_workshop_table(${fixture.a.manager}::uuid,${project}::uuid,${fixture.table},-1)`;
      await tx.$executeRawUnsafe('SET CONSTRAINTS workshop_assignment_capacity IMMEDIATE');
    }, { timeout: 30000 });
    const results = await Promise.allSettled([assign(fixture.a.project), assign(fixture.b.project)]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter(result => result.status === "rejected")).toHaveLength(1);
    const active = await db.$queryRaw<{ count: bigint }[]>`SELECT count(*) FROM labassist_student.workshop_table_assignments WHERE table_id=${fixture.table} AND released_at IS NULL`;
    expect(active[0].count).toBe(1n);
    const [winner] = await db.$queryRaw<{ project_id: string }[]>`SELECT project_id FROM labassist_student.workshop_table_assignments WHERE table_id=${fixture.table} AND released_at IS NULL`;
    const move = (target: string) => db.$transaction(tx => tx.$queryRaw`SELECT labassist_student.assign_workshop_table(${fixture.a.manager}::uuid,${winner.project_id}::uuid,${target},0)`, { timeout: 30000 });
    const moves = await Promise.allSettled([move(fixture.targetA), move(fixture.targetB)]);
    expect(moves.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(moves.filter(result => result.status === "rejected")).toHaveLength(1);
    const loser = winner.project_id === fixture.a.project ? fixture.b.project : fixture.a.project;
    await db.$queryRaw`SELECT labassist_student.assign_workshop_table(${fixture.a.manager}::uuid,${loser}::uuid,${fixture.table},-1)`;
    const before = await db.$queryRaw<{ project_id: string; table_id: string; revision: number }[]>`SELECT project_id,table_id,revision FROM labassist_student.workshop_table_assignments WHERE project_id IN (${winner.project_id}::uuid,${loser}::uuid)`;
    const swap = () => db.$transaction(tx => tx.$queryRaw`SELECT labassist_student.swap_workshop_tables(${fixture.a.manager}::uuid,${winner.project_id}::uuid,${loser}::uuid,1,0)::text`, { timeout: 30000 });
    const swaps = await Promise.allSettled([swap(), swap()]);
    expect(swaps.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(swaps.filter(result => result.status === "rejected")).toHaveLength(1);
    const after = await db.$queryRaw<{ project_id: string; table_id: string; revision: number }[]>`SELECT project_id,table_id,revision FROM labassist_student.workshop_table_assignments WHERE project_id IN (${winner.project_id}::uuid,${loser}::uuid)`;
    expect(after.find(row => row.project_id === winner.project_id)).toMatchObject({ table_id: before.find(row => row.project_id === loser)!.table_id, revision: 2 });
    expect(after.find(row => row.project_id === loser)).toMatchObject({ table_id: before.find(row => row.project_id === winner.project_id)!.table_id, revision: 1 });
  }, 60000);
  it("shows shared-table members to students and hides unrelated details from supervisors", async () => {
    const rollback = new Error("rollback role fixture");
    try {
      await db.$transaction(async tx => {
        const a = await attendanceFixture(tx), b = await attendanceFixture(tx);
        const table = `roles-${randomUUID()}`;
        await tx.$executeRaw`INSERT INTO labassist_student.workshop_tables(id,shape,team_capacity) VALUES(${table},'ROUND',2)`;
        await tx.$queryRaw`SELECT labassist_student.assign_workshop_table(${a.manager}::uuid,${a.project}::uuid,${table},-1)`;
        await tx.$queryRaw`SELECT labassist_student.assign_workshop_table(${a.manager}::uuid,${b.project}::uuid,${table},-1)`;
        const service = new WorkshopTablesService(tx as never);
        const student = (await service.map({ id: a.students[0], role: Role.STUDENT } as never)).find(t => t.id === table)!;
        expect(student.assignments).toHaveLength(2);
        expect(student.assignments.find(g => g.projectId === a.project)?.highlighted).toBe(true);
        expect(student.assignments.find(g => g.projectId === b.project)?.members).toHaveLength(2);
        const supervisor = (await service.map({ id: a.supervisor, role: Role.SUPERVISOR } as never)).find(t => t.id === table)!;
        expect(supervisor.assignments.find(g => g.projectId === a.project)).toMatchObject({ highlighted: true });
        expect(supervisor.assignments.find(g => g.projectId === null)).toMatchObject({ name: null, members: [], highlighted: false });
        await expect(service.map({ id: a.head, role: Role.DEPARTMENT_HEAD } as never)).rejects.toMatchObject({ status: 403 });
        throw rollback;
      }, { timeout: 30000 });
      throw new Error("Fixture must roll back");
    } catch (error) { if (error !== rollback) throw error; }
  }, 40000);
  it("swaps two full tables atomically and rejects stale revisions", async () => {
    const rollback = new Error("rollback swap fixture");
    try {
      await db.$transaction(async tx => {
        const a = await attendanceFixture(tx), b = await attendanceFixture(tx);
        const first = `swap-${randomUUID()}`, second = `swap-${randomUUID()}`;
        await tx.$executeRaw`INSERT INTO labassist_student.workshop_tables(id,shape,team_capacity) VALUES(${first},'RECT',1),(${second},'ROUND',1)`;
        await tx.$queryRaw`SELECT labassist_student.assign_workshop_table(${a.manager}::uuid,${a.project}::uuid,${first},-1)`;
        await tx.$queryRaw`SELECT labassist_student.assign_workshop_table(${a.manager}::uuid,${b.project}::uuid,${second},-1)`;
        await tx.$queryRaw`SELECT labassist_student.swap_workshop_tables(${a.manager}::uuid,${a.project}::uuid,${b.project}::uuid,0,0)::text`;
        await tx.$executeRawUnsafe('SET CONSTRAINTS workshop_assignment_capacity IMMEDIATE');
        const rows = await tx.$queryRaw<{ project_id: string; table_id: string; revision: number }[]>`SELECT project_id,table_id,revision FROM labassist_student.workshop_table_assignments WHERE project_id IN (${a.project}::uuid,${b.project}::uuid)`;
        expect(rows.find(r => r.project_id === a.project)).toMatchObject({ table_id: second, revision: 1 });
        expect(rows.find(r => r.project_id === b.project)).toMatchObject({ table_id: first, revision: 1 });
        await tx.$executeRawUnsafe("SAVEPOINT over_capacity");
        try { await expect(tx.$queryRaw`SELECT labassist_student.assign_workshop_table(${a.manager}::uuid,${a.project}::uuid,${first},1)`).rejects.toThrow(/capacity exceeded/i); }
        finally { await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT over_capacity"); }
        await tx.$executeRawUnsafe("SAVEPOINT stale_swap");
        try { await expect(tx.$queryRaw`SELECT labassist_student.swap_workshop_tables(${a.manager}::uuid,${a.project}::uuid,${b.project}::uuid,0,0)::text`).rejects.toThrow(); }
        finally { await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT stale_swap"); }
        throw rollback;
      }, { timeout: 30000 });
      throw new Error("Fixture must roll back");
    } catch (error) { if (error !== rollback) throw error; }
  }, 40000);
  it("exposes authorized management, reassignment history and change notifications", async () => {
    const rollback = new Error("rollback management fixture");
    try {
      await db.$transaction(async tx => {
        const f = await attendanceFixture(tx);
        const first = `manage-${randomUUID()}`, second = `manage-${randomUUID()}`;
        await tx.$executeRaw`INSERT INTO labassist_student.workshop_tables(id,shape,team_capacity) VALUES(${first},'RECT',1),(${second},'ROUND',2)`;
        const service = new WorkshopTablesService(tx as never);
        const manager = { id: f.manager, role: Role.WORKSHOP_MANAGER } as never;
        const student = { id: f.students[0], role: Role.STUDENT } as never;
        await expect(service.clearance(student, f.term)).rejects.toMatchObject({ status: 403 });
        await expect(service.history(student, f.project)).rejects.toMatchObject({ status: 403 });
        await expect(service.capacity(student, first, 2)).rejects.toMatchObject({ status: 403 });
        await expect(service.remove(student, first)).rejects.toMatchObject({ status: 403 });
        await service.assign(manager, { projectId: f.project, tableId: first, expectedRevision: -1 });
        await service.assign(manager, { projectId: f.project, tableId: second, expectedRevision: 0 });
        const history = await service.history(manager, f.project) as { action: string; tableId: string }[];
        expect(history.map(row => row.action)).toEqual(["REASSIGNED", "ASSIGNED"]);
        expect(history[0].tableId).toBe(second);
        const clearance = await service.clearance(manager, f.term) as { id: string; tableId: string }[];
        expect(clearance.find(row => row.id === f.project)?.tableId).toBe(second);
        const notices = await tx.$queryRaw<{ seed_key: string; count: bigint }[]>`SELECT r.seed_key,count(*) FROM labassist_student.workshop_records r JOIN labassist_student.notification_events e ON e.workshop_record_id=r.id JOIN labassist_student.notification_inbox i ON i.event_id=e.id WHERE r.seed_key IN (${`table-assignment:${f.project}:0`},${`table-assignment:${f.project}:1`}) GROUP BY r.seed_key`;
        expect(notices.map(row => row.count)).toEqual([2n, 2n]);
        await service.capacity(manager, first, 2);
        await service.release(manager, { projectId: f.project, expectedRevision: 1 });
        expect(await service.remove(manager, second)).toEqual({ id: second });
        await expect(service.remove(manager, second)).rejects.toMatchObject({ status: 404 });
        throw rollback;
      }, { timeout: 30000 });
      throw new Error("Fixture must roll back");
    } catch (error) { if (error !== rollback) throw error; }
  }, 40000);
  it("restricts allocation, retains history and allows removal only after release", async () => {
    const rollback = new Error("rollback table fixture");
    try {
      await db.$transaction(async tx => {
        const f = await attendanceFixture(tx);
        const table = `test-${randomUUID()}`;
        await tx.$executeRaw`INSERT INTO labassist_student.workshop_tables(id,shape,team_capacity) VALUES(${table},'RECT',2)`;
        const rejects = async (fn: () => Promise<unknown>) => {
          await tx.$executeRawUnsafe("SAVEPOINT expected_error");
          try { await expect(fn()).rejects.toThrow(); } finally { await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT expected_error"); }
        };
        await rejects(() => tx.$queryRaw`SELECT labassist_student.assign_workshop_table(${f.students[0]}::uuid,${f.project}::uuid,${table},-1)`);
        const first = await tx.$queryRaw<{ revision: number }[]>`SELECT labassist_student.assign_workshop_table(${f.manager}::uuid,${f.project}::uuid,${table},-1) AS revision`;
        expect(first[0].revision).toBe(0);
        const service = new WorkshopTablesService(tx as never);
        const manager = { id: f.manager, role: Role.WORKSHOP_MANAGER } as never;
        const available = await service.projects(manager, f.term) as { id: string; projectNumber: string | null }[];
        expect(available.find(p => p.id === f.project)).toMatchObject({ id: f.project, projectNumber: null });
        const terms = await service.terms(manager) as { id: string; isCurrent: boolean }[];
        expect(terms.find(t => t.id === f.term)?.isCurrent).toBe(true);
        const own = await service.map({ id: f.students[0], role: Role.STUDENT } as never);
        const other = await service.map({ id: f.foreign, role: Role.SUPERVISOR } as never);
        expect(own.find(t => t.id === table)?.assignments[0]).toMatchObject({ projectId: f.project, highlighted: true });
        expect(other.find(t => t.id === table)?.assignments[0]).toMatchObject({ projectId: null, name: null, members: [], highlighted: false });
        await expect(service.assign({ id: f.students[0], role: Role.STUDENT } as never, { projectId: f.project, tableId: table, expectedRevision: 0 })).rejects.toMatchObject({ status: 403 });
        const notices = await tx.$queryRaw<{ recipient_id: string; category: string }[]>`SELECT i.recipient_id,r.category FROM labassist_student.notification_inbox i JOIN labassist_student.notification_events e ON e.id=i.event_id JOIN labassist_student.workshop_records r ON r.id=e.workshop_record_id WHERE r.seed_key=${`table-assignment:${f.project}:0`} ORDER BY i.recipient_id`;
        expect(notices.map(n => n.recipient_id).sort()).toEqual([...f.students].sort());
        expect(notices.every(n => n.category === "table")).toBe(true);
        await rejects(() => tx.$queryRaw`SELECT labassist_student.assign_workshop_table(${f.manager}::uuid,${f.project}::uuid,${table},-1)`);
        await rejects(() => tx.$executeRaw`UPDATE labassist_student.workshop_tables SET deleted_at=clock_timestamp() WHERE id=${table}`);
        const released = await tx.$queryRaw<{ revision: number }[]>`SELECT labassist_student.release_workshop_table(${f.manager}::uuid,${f.project}::uuid,0) AS revision`;
        expect(released[0].revision).toBe(1);
        await tx.$executeRaw`UPDATE labassist_student.workshop_tables SET deleted_at=clock_timestamp() WHERE id=${table}`;
        await rejects(() => tx.$queryRaw`SELECT labassist_student.assign_workshop_table(${f.manager}::uuid,${f.project}::uuid,${table},1)`);
        const history = await tx.$queryRaw<{ action: string }[]>`SELECT action FROM labassist_student.workshop_table_history WHERE project_id=${f.project}::uuid ORDER BY revision`;
        expect(history.map(h => h.action)).toEqual(["ASSIGNED", "RELEASED"]);
        throw rollback;
      }, { timeout: 30000 });
      throw new Error("Fixture must roll back");
    } catch (error) { if (error !== rollback) throw error; }
  }, 40000);
  it("requires the confirmed clearance revision and atomically releases the selected term", async () => {
    const rollback = new Error("rollback clearance fixture");
    try {
      await db.$transaction(async tx => {
        const f = await attendanceFixture(tx);
        const table = `test-${randomUUID()}`;
        await tx.$executeRaw`INSERT INTO labassist_student.workshop_tables(id,shape,team_capacity) VALUES(${table},'ROUND',1)`;
        await tx.$queryRaw`SELECT labassist_student.assign_workshop_table(${f.manager}::uuid,${f.project}::uuid,${table},-1)`;
        const handover = randomUUID();
        await tx.$executeRaw`INSERT INTO labassist_student.workshop_handovers(id,project_id,issued_by,issued_on) VALUES(${handover}::uuid,${f.project}::uuid,${f.manager}::uuid,CURRENT_DATE)`;
        await tx.$executeRaw`INSERT INTO labassist_student.workshop_handover_items(handover_id,name,quantity,returned_good) VALUES(${handover}::uuid,'Test equipment',3,1)`;
        const service = new WorkshopTablesService({ $transaction: (fn: (client: typeof tx) => unknown) => fn(tx) } as never);
        const actor = { id: f.manager, role: Role.WORKSHOP_MANAGER } as never;
        await expect(service.releaseAll(actor, { termId: f.term, assignments: [{ projectId: f.project, expectedRevision: 1 }] })).rejects.toMatchObject({ status: 409 });
        expect(await service.releaseAll(actor, { termId: f.term, assignments: [{ projectId: f.project, expectedRevision: 0 }] })).toEqual({ released: 1 });
        const rows = await tx.$queryRaw<{ released_at: Date | null }[]>`SELECT released_at FROM labassist_student.workshop_table_assignments WHERE project_id=${f.project}::uuid`;
        expect(rows[0].released_at).toBeTruthy();
        const obligations = await tx.$queryRaw<{ project_id: string; outstanding: bigint }[]>`SELECT project_id,outstanding FROM labassist_student.workshop_handover_summary WHERE id=${handover}::uuid`;
        expect(obligations).toEqual([{ project_id: f.project, outstanding: 2n }]);
        throw rollback;
      }, { timeout: 30000 });
      throw new Error("Fixture must roll back");
    } catch (error) { if (error !== rollback) throw error; }
  }, 40000);
});
