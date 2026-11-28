import { ProjectFinanceService } from "../../src/project-finance/project-finance.service";
import { ProjectWorkService } from "../../src/project-work/project-work.service";
import { Role } from "../../src/common/security/identity";

describe("project BOM", () => {
  const member = { id: "student", role: Role.STUDENT } as any;
  const input = { items: [{ catalogKey: "board", name: "Untrusted name", quantity: 2, role: "Control", reason: "Needed" }, { name: "Solar panel", quantity: 1, role: "Power", reason: "Needed" }] };
  let tx: any, work: ProjectWorkService;
  beforeEach(() => {
    tx = { $queryRaw: jest.fn(async (strings: TemplateStringsArray) => strings.join("?").includes("project_students") ? [{ read_only: false }] : strings.join("?").includes("FROM labassist_student.project_budgets") ? [{ project_id: "project" }] : []), $executeRaw: jest.fn(async () => 1), catalog_parts: { findMany: jest.fn(async () => [{ key: "board", name_en: "Catalog Board" }]) } };
    const db = { $transaction: (fn: any) => fn(tx) } as any;
    work = new ProjectWorkService(db, new ProjectFinanceService(db));
  });
  it("rejects staff and nonmembers before reading or writing the BOM", async () => {
    await expect(work.bom({ ...member, role: Role.SUPERVISOR }, "project")).rejects.toThrow();
    tx.$queryRaw.mockResolvedValue([]);
    await expect(work.saveBomSuggestions(member, "project", input)).rejects.toThrow("Project finances not found");
    expect(tx.$executeRaw.mock.calls.every((call: any[]) => String(call[0][0]).includes("pg_advisory_xact_lock"))).toBe(true);
  });
  it("saves verified catalog names and missing requirements in one transaction", async () => {
    await expect(work.saveBomSuggestions(member, "project", input)).resolves.toEqual({ saved: 2 });
    const calls = tx.$executeRaw.mock.calls;
    expect(calls).toHaveLength(3);
    expect(calls[1]).toContain("Catalog Board");
    expect(calls[1]).not.toContain("Untrusted name");
    expect(calls[2]).toContain("Solar panel");
  });
  it("rejects writes to a read-only project and requires a configured budget", async () => {
    tx.$queryRaw.mockImplementation(async (strings: TemplateStringsArray) => strings.join("?").includes("project_students") ? [{ read_only: true }] : []);
    await expect(work.saveBomSuggestions(member, "project", input)).rejects.toThrow("read-only");
    tx.$queryRaw.mockImplementation(async (strings: TemplateStringsArray) => strings.join("?").includes("project_students") ? [{ read_only: false }] : []);
    await expect(work.saveBomSuggestions(member, "project", input)).rejects.toThrow("budget and currency first");
  });
  it("rejects unknown catalog keys and stale or cross-project edits", async () => {
    tx.catalog_parts.findMany.mockResolvedValue([]);
    await expect(work.saveBomSuggestions(member, "project", input)).rejects.toThrow("no longer available");
    expect(tx.$executeRaw.mock.calls.every((call: any[]) => String(call[0][0]).includes("pg_advisory_xact_lock"))).toBe(true);
    await expect(work.updateBomItem(member, "project", "other-item", { expectedRevision: 0, quantity: 3 })).rejects.toThrow("changed or was not found");
  });
});
