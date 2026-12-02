import { Prisma } from "@prisma/client";
import { DepartmentProjectController, DepartmentProjectService } from "../../src/project-work/department-project.controller";
import { Role } from "../../src/common/security/identity";
describe("group transaction failure contracts", () => {
  const input = {
    title: "Team",
    projectNumber: "T-1",
    termId: "11111111-1111-4111-8111-111111111111",
    studentIds: ["22222222-2222-4222-8222-222222222222", "33333333-3333-4333-8333-333333333333"],
    supervisorIds: ["44444444-4444-4444-8444-444444444444"],
    confirmedTransfer: false,
  };
  it.each([
    ["P2002", undefined, 409],
    ["P2010", "23505", 409],
    ["P2010", "P0001", 400],
    ["P2010", "23514", 400],
  ])("maps driver %s / %s to controlled status %s", async (code, detail, status) => {
    const error = new Prisma.PrismaClientKnownRequestError("private driver detail", {
      code,
      clientVersion: "test",
      meta: detail ? { code: detail } : undefined,
    });
    const service = new DepartmentProjectService({
      $transaction: jest.fn().mockRejectedValue(error),
    } as never);
    await expect(
      service.save({ id: "head", role: Role.DEPARTMENT_HEAD } as never, input),
    ).rejects.toMatchObject({ status });
  });
  it.each([
    Error("offline"),
    new Prisma.PrismaClientKnownRequestError("offline", { code: "P2028", clientVersion: "test" }),
  ])("does not turn unknown transaction failure into a successful save %#", async (error) => {
    const service = new DepartmentProjectService({
      $transaction: jest.fn().mockRejectedValue(error),
    } as never);
    await expect(service.save({ id: "head" } as never, input)).rejects.toBe(error);
  });
  it("returns groups with their individual assignments and available terms", async () => {
    const groups = [{ id: "p", studentSupervisors: [{ studentId: "s", supervisorId: "a" }] }];
    const terms = [{ id: "t", name: "Term" }];
    const query = jest.fn().mockResolvedValueOnce(groups).mockResolvedValueOnce(terms);
    const service = new DepartmentProjectService({ $queryRaw: query } as never);
    await expect(service.list()).resolves.toEqual({ groups, openTerms: terms });
  });
  it("passes actor and expected revision through the group endpoints", () => {
    const save = jest.fn(); const list = jest.fn();
    const controller = new DepartmentProjectController({ save, list } as never);
    const actor = { id: "head", role: Role.DEPARTMENT_HEAD };
    controller.list();
    controller.create({ actor } as never, input);
    controller.update({ actor } as never, "p", { ...input, expectedUpdatedAt: "2026-01-01T00:00:00Z" });
    expect(list).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenNthCalledWith(1, actor, input);
    expect(save).toHaveBeenNthCalledWith(2, actor, expect.objectContaining(input), "p", "2026-01-01T00:00:00Z");
  });
});
