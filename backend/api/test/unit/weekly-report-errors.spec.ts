import { Prisma } from "@prisma/client";
import { WeeklyReportsService } from "../../src/reports/services/weekly-reports.service";
import { Actor } from "../../src/common/security/identity";
const student = { id: "student", role: "STUDENT" } as Actor,
  sup = { id: "supervisor", role: "SUPERVISOR" } as Actor;
describe("Weekly API failure boundaries", () => {
  let repository: any, service: WeeklyReportsService;
  beforeEach(() => {
    repository = {
      scope: jest.fn().mockResolvedValue({ writable: true }),
      documents: jest.fn().mockResolvedValue([{ id: "doc" }]),
      periods: jest.fn().mockResolvedValue([{ id: "period" }]),
      create: jest.fn().mockResolvedValue("doc"),
      save: jest.fn().mockResolvedValue(undefined),
      submissionInfo: jest.fn().mockResolvedValue({ id: "submission", state: "SUBMITTED" }),
      open: jest.fn(),
      submit: jest.fn(),
      revise: jest.fn(),
      review: jest.fn(),
    };
    service = new WeeklyReportsService(repository);
  });
  it("rejects staff/student role crossings before querying report contents", async () => {
    await expect(service.list({ ...student, role: "DEPARTMENT_HEAD" }, "p")).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      service.create(sup, "p", { periodId: "period", content: {} as any }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      service.review(student, "p", "doc", "submission", {
        requestKey: "key",
        body: "Review",
        decision: "REVIEWED",
      }),
    ).rejects.toMatchObject({ status: 403 });
    expect(repository.documents).not.toHaveBeenCalled();
  });
  it("missing membership, absent documents and closed projects never reach writes", async () => {
    repository.scope.mockResolvedValueOnce(undefined);
    await expect(service.list(student, "p")).rejects.toMatchObject({ status: 404 });
    repository.documents.mockResolvedValueOnce([]);
    await expect(service.read(student, "p", "missing")).rejects.toMatchObject({ status: 404 });
    repository.scope.mockResolvedValueOnce({ writable: false });
    await expect(
      service.save(student, "p", "doc", { expectedRevision: 0, content: {} as any }),
    ).rejects.toMatchObject({ status: 409 });
    expect(repository.save).not.toHaveBeenCalled();
  });
  it.each([undefined, { id: "submission", state: "WITHDRAWN" }])(
    "foreign or withdrawn submissions cannot be opened (%j)",
    async (item) => {
      repository.submissionInfo.mockResolvedValue(item);
      await expect(service.open(student, "p", "doc", "submission")).rejects.toMatchObject({
        status: 404,
      });
      expect(repository.open).not.toHaveBeenCalled();
    },
  );
  it.each([
    ["P0001", "Report revision conflict", 409],
    ["P0001", "Submitted document is locked", 409],
    ["P0001", "Submission key reused with different data", 409],
    ["P0001", "Current teammate required", 404],
    ["P0001", "Project supervisor required", 404],
    ["P0001", "Weekly submission window is closed", 400],
    ["23514", "Invalid report content", 400],
  ])("maps controlled SQL %s %s to HTTP %s without leaking SQL", async (code, message, status) => {
    repository.save.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("Raw query failed", {
        code: "P2010",
        clientVersion: "6.19.0",
        meta: { code, message },
      }),
    );
    await expect(
      service.save(student, "p", "doc", { expectedRevision: 0, content: {} as any }),
    ).rejects.toMatchObject({ status });
  });
  it.each([
    Error("offline"),
    new Prisma.PrismaClientKnownRequestError("Unknown database failure", {
      code: "P2010",
      clientVersion: "6.19.0",
      meta: { code: "XX000", message: "Internal failure" },
    }),
  ])("unexpected infrastructure failures remain failures", async (failure) => {
    repository.save.mockRejectedValue(failure);
    await expect(
      service.save(student, "p", "doc", { expectedRevision: 0, content: {} as any }),
    ).rejects.toBe(failure);
  });
});
import { WeeklyReportsRepository } from "../../src/reports/repositories/weekly-reports.repository";
it("losing membership before the write lock fails closed without running the mutation", async () => {
  const tx = { $queryRaw: jest.fn().mockResolvedValue([]) };
  const database = { $transaction: async (action: any) => action(tx) };
  const reports = new WeeklyReportsRepository(database as any);
  await expect(reports.create(student, "project", "period", {} as any)).rejects.toMatchObject({
    status: 404,
  });
  expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
});
