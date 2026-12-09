import "../../src/config/environment";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { attendanceFixture, removeAttendanceFixture } from "./attendance-fixture";
import { CircuitsService } from "../../src/project-work/circuits.controller";
import type { Actor } from "../../src/common/security/identity";
import type { CircuitWorkspace } from "../../../../shared/circuits/contracts";
describe("Sprint 7 persisted circuits", () => {
  const db = new PrismaClient();
  afterAll(() => db.$disconnect());
  it("isolates teams, protects frozen versions, rejects stale saves and forks without changing source", async () => {
    const rollback = new Error("rollback sprint7 fixture");
    try {
      await db.$transaction(
        async (tx) => {
          const f = await attendanceFixture(tx),
            outside = await attendanceFixture(tx);
          const service = new CircuitsService(
            new Proxy(tx, {
              get(target, key) {
                if (key === "$transaction") return (fn: (t: typeof tx) => unknown) => fn(tx);
                const value = Reflect.get(target, key);
                return typeof value === "function" ? value.bind(target) : value;
              },
            }) as never,
          );
          const owner = { id: f.students[0], role: "STUDENT" } as Actor,
            teammate = { id: f.students[1], role: "STUDENT" } as Actor,
            outsider = { id: outside.students[0], role: "STUDENT" } as Actor;
          const w = async (a = owner) => (await service.workspace(a)) as CircuitWorkspace;
          const key = randomUUID();
          const created = (await service.command(owner, {
            action: "create",
            name: "Concurrency bench",
            requestKey: key,
            projectId: f.project,
          })) as { id: string }[];
          const id = created[0]!.id;
          expect(
            (
              (await service.command(owner, {
                action: "create",
                name: "Concurrency bench",
                requestKey: key,
                projectId: f.project,
              })) as { id: string }[]
            )[0]!.id,
          ).toBe(id);
          let c = (await w()).circuits.find((c) => c.id === id)!;
          expect(c.versions).toHaveLength(1);
          expect((await w(teammate)).circuits.find((c) => c.id === id)).toBeUndefined();
          await service.command(owner, {
            action: "share",
            id,
            revision: c.revision,
            enabled: true,
            projectId: f.project,
          });
          c = (await w(teammate)).circuits.find((c) => c.id === id)!;
          expect(c.teamShared).toBe(true);
          const stale = c.revision;
          await service.command(teammate, {
            action: "save",
            id,
            revision: stale,
            data: { parts: [], wires: [] },
            label: "Teammate checkpoint",
          });
          const reject = async (fn: () => Promise<unknown>, status: number) => {
            await tx.$executeRawUnsafe("SAVEPOINT expected_rejection");
            try {
              await expect(fn()).rejects.toMatchObject({ status });
            } finally {
              await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT expected_rejection");
            }
          };
          await reject(
            () =>
              service.command(owner, {
                action: "save",
                id,
                revision: stale,
                data: { parts: [], wires: [] },
              }),
            409,
          );
          c = (await w()).circuits.find((c) => c.id === id)!;
          expect(c.versions).toHaveLength(2);
          expect((await w(outsider)).circuits.find((c) => c.id === id)).toBeUndefined();
          await reject(
            () =>
              service.command(outsider, {
                action: "save",
                id,
                revision: c.revision,
                data: { parts: [], wires: [] },
              }),
            403,
          );
          await reject(
            () =>
              service.command(teammate, {
                action: "share",
                id,
                revision: c.revision,
                enabled: false,
              }),
            403,
          );
          await reject(
            () =>
              service.command(owner, {
                action: "save",
                id,
                revision: c.revision,
                data: {
                  parts: [{ id: "unknown", type: "not-a-real-model", x: 0, z: 0, rot: 0 }],
                  wires: [],
                },
              }),
            400,
          );
          const publication = (
            (await service.command(owner, {
              action: "publish",
              id,
              versionId: c.headVersion,
              mode: "VIEW",
              name: c.name,
            })) as { id: string }[]
          )[0]!.id;
          const frozen = (await w()).publications.find((p) => p.id === publication)!.versionId;
          const request = (
            (await service.command(outsider, { action: "request-copy", id: publication })) as {
              id: string;
            }[]
          )[0]!.id;
          await reject(
            () =>
              service.command(outsider, {
                action: "fork",
                id: publication,
                requestKey: randomUUID(),
              }),
            403,
          );
          await service.command(owner, {
            action: "decide-copy",
            id: request,
            revision: 0,
            approve: true,
          });
          const forkKey = randomUUID();
          const copy = (
            (await service.command(outsider, {
              action: "fork",
              id: publication,
              requestKey: forkKey,
            })) as { id: string }[]
          )[0]!.id;
          expect(copy).not.toBe(id);
          expect(
            (
              (await service.command(outsider, {
                action: "fork",
                id: publication,
                requestKey: forkKey,
              })) as { id: string }[]
            )[0]!.id,
          ).toBe(copy);
          await service.command(owner, {
            action: "restore",
            id,
            revision: c.revision,
            versionId: c.versions[1]!.id,
          });
          expect((await w()).publications.find((p) => p.id === publication)!.versionId).toBe(
            frozen,
          );
          expect((await w()).circuits.find((c) => c.id === id)!.versions).toHaveLength(3);
          const copied = (await w(outsider)).circuits.find((c) => c.id === copy)!;
          await service.command(outsider, {
            action: "save",
            id: copy,
            revision: copied.revision,
            data: { parts: [], wires: [] },
            label: "My independent edit",
          });
          expect((await w()).circuits.find((c) => c.id === id)!.versions).toHaveLength(3);
          let latest = (await w()).circuits.find((c) => c.id === id)!;
          await service.command(owner, { action: "retire", id, revision: latest.revision });
          latest = (await w()).circuits.find((c) => c.id === id)!;
          expect(latest.retiredAt).toBeTruthy();
          expect(latest.versions).toHaveLength(3);
          await service.command(owner, { action: "unretire", id, revision: latest.revision });
          expect((await w()).circuits.find((c) => c.id === id)!.retiredAt).toBeNull();
          await tx.$executeRaw`UPDATE labassist_student.projects SET status='COMPLETED' WHERE id=${f.project}::uuid`;
          expect((await w()).circuits.find((c) => c.id === id)!.readOnly).toBe(true);
          await reject(
            () =>
              service.command(owner, {
                action: "save",
                id,
                revision: 3,
                data: { parts: [], wires: [] },
              }),
            403,
          );
          await expect(
            service.workspace({ id: f.supervisor, role: "SUPERVISOR" } as Actor),
          ).rejects.toMatchObject({ status: 403 });
          throw rollback;
        },
        { timeout: 60000 },
      );
    } catch (e) {
      if (e !== rollback) throw e;
    }
  });
  it("allows exactly one simultaneous save for the same revision", async () => {
    const f = await db.$transaction((tx) => attendanceFixture(tx));
    const service = new CircuitsService(db as never);
    const owner = { id: f.students[0], role: "STUDENT" } as Actor;
    const teammate = { id: f.students[1], role: "STUDENT" } as Actor;
    let id = "";
    try {
      id = (
        (await service.command(owner, {
          action: "create",
          name: "Simultaneous save fixture",
          requestKey: randomUUID(),
          projectId: f.project,
        })) as { id: string }[]
      )[0]!.id;
      let c = ((await service.workspace(owner)) as CircuitWorkspace).circuits.find(
        (c) => c.id === id,
      )!;
      await service.command(owner, {
        action: "share",
        id,
        revision: c.revision,
        enabled: true,
        projectId: f.project,
      });
      c = ((await service.workspace(owner)) as CircuitWorkspace).circuits.find((c) => c.id === id)!;
      const results = await Promise.allSettled([
        service.command(owner, {
          action: "save",
          id,
          revision: c.revision,
          data: { parts: [], wires: [] },
          label: "Owner race",
        }),
        service.command(teammate, {
          action: "save",
          id,
          revision: c.revision,
          data: { parts: [], wires: [] },
          label: "Teammate race",
        }),
      ]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const failed = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
      expect(failed.reason).toMatchObject({ status: 409 });
      expect(
        ((await service.workspace(owner)) as CircuitWorkspace).circuits.find((c) => c.id === id)!
          .versions,
      ).toHaveLength(2);
    } finally {
      await db.$transaction(
        async (tx) => {
          // Only this isolated test database fixture is removed. Trigger state rolls back on error.
          for (const table of [
            "circuit_documents",
            "circuit_versions",
            "circuit_version_parts",
            "circuit_version_wires",
          ])
            await tx.$executeRawUnsafe(
              "ALTER TABLE labassist_student." + table + " DISABLE TRIGGER USER",
            );
          await tx.$executeRaw`UPDATE labassist_student.circuit_documents SET head_version=NULL,share_checkpoint_version=NULL WHERE id=${id || randomUUID()}::uuid`;
          await tx.$executeRaw`DELETE FROM labassist_student.circuit_version_wires WHERE version_id IN (SELECT id FROM labassist_student.circuit_versions WHERE circuit_id=${id || randomUUID()}::uuid)`;
          await tx.$executeRaw`DELETE FROM labassist_student.circuit_version_parts WHERE version_id IN (SELECT id FROM labassist_student.circuit_versions WHERE circuit_id=${id || randomUUID()}::uuid)`;
          await tx.$executeRaw`DELETE FROM labassist_student.circuit_versions WHERE circuit_id=${id || randomUUID()}::uuid`;
          await tx.$executeRaw`DELETE FROM labassist_student.circuit_documents WHERE id=${id || randomUUID()}::uuid`;
          for (const table of [
            "circuit_documents",
            "circuit_versions",
            "circuit_version_parts",
            "circuit_version_wires",
          ])
            await tx.$executeRawUnsafe(
              "ALTER TABLE labassist_student." + table + " ENABLE TRIGGER USER",
            );
          await tx.$executeRaw`DELETE FROM labassist_student.circuit_mutation_receipts WHERE actor_id IN (${f.students[0]}::uuid,${f.students[1]}::uuid)`;
        await removeAttendanceFixture(tx, f);
        },
        { timeout: 30000 },
      );
    }
  });
});
