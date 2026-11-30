import { Prisma } from "@prisma/client";
import { DepartmentProjectService } from "../../src/project-work/department-project.controller";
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
});
