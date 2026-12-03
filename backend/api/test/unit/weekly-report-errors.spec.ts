import { WeeklyReportsRepository } from "../../src/reports/repositories/weekly-reports.repository";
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
      attachments: jest.fn().mockResolvedValue(undefined),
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
  it('blocks archived review writes before invoking feedback storage',async()=>{
    repository.scope.mockResolvedValue({writable:false,reviewable:false});
    await expect(service.review(sup,'p','doc','submission',{requestKey:'key',body:'Review',decision:'REVIEWED'})).rejects.toMatchObject({status:409});
    expect(repository.review).not.toHaveBeenCalled();
  });
});

it("losing membership before the write lock fails closed without running the mutation", async () => {
  const tx = { $queryRaw: jest.fn().mockResolvedValue([]) };
  const database = { $transaction: async (action: any) => action(tx) };
  const reports = new WeeklyReportsRepository(database as any);
  await expect(reports.create(student, "project", "period", {} as any)).rejects.toMatchObject({
    status: 404,
  });
  expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
});

import {
  fileType,
  ReportFilesController,
} from "../../src/reports/controllers/report-files.controller";
const fileSystem: typeof import("node:fs/promises") = require("node:fs/promises");
describe("Report attachment validation and storage failures", () => {
  afterEach(() => jest.restoreAllMocks());
  it("recognizes supported signatures and refuses disguised executables or invalid UTF-8", () => {
    expect(fileType(Buffer.from("%PDF-1.7"), "x.exe")).toBe("application/pdf");
    expect(fileType(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), "x")).toBe("image/png");
    expect(fileType(Buffer.from([255, 216, 255]), "x")).toBe("image/jpeg");
    expect(fileType(Buffer.from("RIFF0000WEBP"), "x")).toBe("image/webp");
    expect(fileType(Buffer.from("نص"), "x.TXT")).toBe("text/plain");
    for (const [bytes, name] of [
      [Buffer.from("<script>"), "x.html"],
      [Buffer.from([0]), "x.txt"],
      [Buffer.from([255]), "x.txt"],
    ] as const)
      expect(() => fileType(bytes, name)).toThrow();
  });
  it("rejects empty/oversize uploads before opening a transaction", async () => {
    const db = { $transaction: jest.fn() },
      controller = new ReportFilesController(db as any);
    for (const bytes of [Buffer.alloc(0), Buffer.alloc(5 * 1024 * 1024 + 1)])
      await expect(
        controller.upload({ actor: student }, "p", {
          id: "f",
          name: "a.txt",
          base64: bytes.toString("base64"),
        }),
      ).rejects.toMatchObject({ status: 400 });
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it("fails closed for missing or malformed membership responses", async () => {
    for (const rows of [[], null]) {
      const tx = { $queryRaw: jest.fn().mockResolvedValue(rows) },
        db = { $transaction: (fn: any) => fn(tx) };
      await expect(
        new ReportFilesController(db as any).upload({ actor: student }, "p", {
          id: "f",
          name: "a.txt",
          base64: Buffer.from("notes").toString("base64"),
        }),
      ).rejects.toMatchObject({ status: 404 });
    }
  });
  it("maps missing physical files to a private not-found response", async () => {
    const db = {
      $queryRaw: jest
        .fn()
        .mockResolvedValue([
          { storage_key: "missing", original_name: "x.txt", mime_type: "text/plain" },
        ]),
    };
    jest
      .spyOn(fileSystem, "readFile")
      .mockRejectedValue(Object.assign(Error("missing"), { code: "ENOENT" }));
    await expect(
      new ReportFilesController(db as any).download({ actor: student }, "p", "f"),
    ).rejects.toMatchObject({ status: 404 });
  });
  it("cleans up file bytes when the database insert fails", async () => {
    jest.spyOn(fileSystem, "mkdir").mockResolvedValue(undefined);
    jest.spyOn(fileSystem, "writeFile").mockResolvedValue(undefined);
    const remove = jest.spyOn(fileSystem, "unlink").mockRejectedValue(Error("already missing"));
    const failure = Error("database unavailable"),
      tx = {
        $queryRaw: jest
          .fn()
          .mockResolvedValueOnce([{ id: "member" }])
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([]),
        $executeRaw: jest.fn().mockRejectedValue(failure),
      };
    const db = { $transaction: (fn: any) => fn(tx) };
    await expect(
      new ReportFilesController(db as any).upload({ actor: student }, "p", {
        id: "f",
        name: "a.txt",
        base64: Buffer.from("notes").toString("base64"),
      }),
    ).rejects.toBe(failure);
    expect(remove).toHaveBeenCalled();
  });
  it("propagates disk errors and detects an orphan file with conflicting bytes", async () => {
    jest.spyOn(fileSystem, "mkdir").mockResolvedValue(undefined);
    const write = jest.spyOn(fileSystem, "writeFile"),
      read = jest.spyOn(fileSystem, "readFile");
    const make = () =>
      new ReportFilesController({
        $transaction: (fn: any) =>
          fn({
            $queryRaw: jest
              .fn()
              .mockResolvedValueOnce([{ id: "member" }])
              .mockResolvedValueOnce([])
              .mockResolvedValueOnce([]),
            $executeRaw: jest.fn(),
          }),
      } as any);
    const body = { id: "f", name: "a.txt", base64: Buffer.from("notes").toString("base64") };
    write.mockRejectedValueOnce(Error("disk full"));
    await expect(make().upload({ actor: student }, "p", body)).rejects.toThrow("disk full");
    write.mockRejectedValueOnce(Object.assign(Error("exists"), { code: "EEXIST" }));
    read.mockResolvedValueOnce(Buffer.from("different"));
    await expect(make().upload({ actor: student }, "p", body)).rejects.toMatchObject({
      status: 409,
    });
    write.mockRejectedValueOnce(Object.assign(Error("exists"), { code: "EEXIST" }));
    read.mockResolvedValueOnce(Buffer.from("notes"));
    expect(await make().upload({ actor: student }, "p", body)).toMatchObject({
      id: "f",
      mime: "text/plain",
    });
  });

});

it('rechecks read-only state atomically before storing supervisor feedback',async()=>{
 const query=jest.fn().mockResolvedValue([]);
 const repository=new WeeklyReportsRepository({$transaction:(fn:any)=>fn({$queryRaw:query})} as any);
 await expect(repository.review(sup,'submission','key','Review','REVIEWED')).rejects.toMatchObject({status:409});
 expect(query).toHaveBeenCalledTimes(1);
});
