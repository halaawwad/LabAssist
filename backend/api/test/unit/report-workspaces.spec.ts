import { ReportWorkspacesService } from "../../src/reports/services/report-workspaces.service";
import { Actor } from "../../src/common/security/identity";
const student = { id: "s", role: "STUDENT" } as Actor;
const supervisor = { id: "t", role: "SUPERVISOR" } as Actor;
describe("Final report and presentation workspace boundaries", () => {
  let repository: any, access: any, service: ReportWorkspacesService;
  beforeEach(() => {
    repository = {
      validateAssets: jest.fn(),
      criteriaFor: jest.fn().mockResolvedValue({ runId: null, criteria: {} }),
      read: jest.fn().mockResolvedValue({ id: "d", revision: 2 }),
      save: jest.fn().mockResolvedValue({ revision: 3 }),
      submit: jest.fn(),
      window: jest.fn(),
      reopen: jest.fn(),
      submission: jest.fn().mockResolvedValue({ id: "x", state: "SUBMITTED" }),
    };
    access = {
      scope: jest.fn().mockResolvedValue({ writable: true, reviewable: true }),
      open: jest.fn(),
      review: jest.fn(),
    };
    service = new ReportWorkspacesService(repository, access);
  });
  it.each(["FINAL", "PRESENTATION"])("reads %s for project members", async (kind) => {
    await expect(service.read(student, "p", kind)).resolves.toMatchObject({ id: "d" });
    expect(repository.read).toHaveBeenCalledWith(student, "p", kind);
  });
  it.each(["WEEKLY", "final", "OTHER", ""])("rejects unrecognised kind %s", async (kind) => {
    await expect(service.read(student, "p", kind)).rejects.toMatchObject({ status: 400 });
    expect(repository.read).not.toHaveBeenCalled();
  });
  it("rejects staff role crossings and foreign projects without exposing contents", async () => {
    await expect(
      service.read({ ...student, role: "WORKSHOP_MANAGER" }, "p", "FINAL"),
    ).rejects.toMatchObject({ status: 403 });
    access.scope.mockResolvedValue(undefined);
    await expect(service.read(student, "p", "FINAL")).rejects.toMatchObject({ status: 404 });
    expect(repository.read).not.toHaveBeenCalled();
  });
  it("never lets supervisors write student drafts", async () => {
    await expect(
      service.save(supervisor, "p", "FINAL", { expectedRevision: 2, content: {} }),
    ).rejects.toMatchObject({ status: 403 });
    expect(repository.save).not.toHaveBeenCalled();
  });
  it("rejects edits and staff changes in archived or closed terms", async () => {
    access.scope.mockResolvedValue({ writable: false, reviewable: false });
    await expect(
      service.save(student, "p", "FINAL", { expectedRevision: 2, content: {} }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      service.window(supervisor, "p", "FINAL", { expectedRevision: -1, isOpen: true }),
    ).rejects.toMatchObject({ status: 409 });
    expect(repository.save).not.toHaveBeenCalled();
    expect(repository.window).not.toHaveBeenCalled();
  });
  it("passes optimistic revisions and the original content through unchanged", async () => {
    const input = { expectedRevision: 2, content: { meta: { title: "CropBot" }, sections: [] } };
    await service.save(student, "p", "FINAL", input);
    expect(repository.save).toHaveBeenCalledWith(student, "p", "FINAL", input);
  });
  it.each(["FINAL", "PRESENTATION"])("a new %s idea does not inherit the previous uploaded source", async kind => {
    repository.read.mockResolvedValue({content:{importedSourceId:"previous-source"}});
    await service.save(student,"p",kind,{expectedRevision:2,content:{},startNew:true});
    expect(repository.save.mock.calls[0][3].content).toEqual({});
  });
  it("bounds oversized payloads before database work", async () => {
    await expect(
      service.save(student, "p", "FINAL", {
        expectedRevision: 0,
        content: { text: "x".repeat(7600000) },
      }),
    ).rejects.toMatchObject({ status: 400 });
    expect(repository.save).not.toHaveBeenCalled();
  });
  it("requires an existing document for submission", async () => {
    repository.read.mockResolvedValue(null);
    await expect(
      service.submit(student, "p", "FINAL", { expectedRevision: 0, requestKey: "k", note: "" }),
    ).rejects.toMatchObject({ status: 404 });
    expect(repository.submit).not.toHaveBeenCalled();
  });
  it("uses the same request key for submission retry", async () => {
    const input = { expectedRevision: 2, requestKey: "key", note: "ready" };
    await service.submit(student, "p", "FINAL", input);
    expect(repository.submit).toHaveBeenCalledWith(student, "p", "FINAL", input);
  });
  it("only assigned supervisors may set windows or reopen", async () => {
    await expect(
      service.window(student, "p", "FINAL", { expectedRevision: -1, isOpen: true }),
    ).rejects.toMatchObject({ status: 403 });
    await service.window(supervisor, "p", "PRESENTATION", { expectedRevision: -1, isOpen: true });
    await service.reopen(supervisor, "p", "FINAL", { expectedRevision: 2 });
    expect(repository.window).toHaveBeenCalled();
    expect(repository.reopen).toHaveBeenCalled();
  });
  it("never opens missing or withdrawn submissions", async () => {
    repository.submission.mockResolvedValue(null);
    await expect(service.open(supervisor, "p", "FINAL", "x")).rejects.toMatchObject({
      status: 404,
    });
    repository.submission.mockResolvedValue({ state: "WITHDRAWN" });
    await expect(service.open(student, "p", "FINAL", "x")).rejects.toMatchObject({ status: 404 });
    expect(access.open).not.toHaveBeenCalled();
  });
  it("opens submitted immutable versions and binds reviews to the requested workspace", async () => {
    await service.open(supervisor, "p", "FINAL", "x");
    expect(access.open).toHaveBeenCalledWith(supervisor, "x");
    const input = { requestKey: "key", body: "Review", decision: "REVIEWED" as const };
    await service.review(supervisor, "p", "FINAL", "x", input);
    expect(access.review).toHaveBeenCalledWith(supervisor, "x", "key", "Review", "REVIEWED");
    await expect(service.review(student, "p", "FINAL", "x", input)).rejects.toMatchObject({
      status: 403,
    });
  });
});
it("can detach a PDF pointer for explicit conversion while ordinary saves keep it", async () => {
  const repository: any = {
    read: jest.fn(async () => ({ content: { importedSourceId: "source" } })),
    validateAssets: jest.fn(),
    save: jest.fn(async () => ({ revision: 4 })),
    importExists: jest.fn(async () => true),
  };
  const access: any = { scope: jest.fn(async () => ({ writable: true, reviewable: true })) };
  const service = new ReportWorkspacesService(repository, access);
  const input: any = {
    expectedRevision: 3,
    content: { meta: { title: "Converted" }, sections: [] },
    detachImportedSource: true,
  };
  await service.save(student, "p", "FINAL", input);
  expect(repository.save.mock.calls[0][3].content.importedSourceId).toBeUndefined();
  await expect(service.save(student, "p", "PRESENTATION", input)).rejects.toThrow("Only final");
  await service.save(student, "p", "FINAL", {
    expectedRevision: 3,
    content: { meta: { title: "Keep source" }, sections: [] },
  });
  expect(repository.save.mock.calls[1][3].content.importedSourceId).toBe("source");
});
