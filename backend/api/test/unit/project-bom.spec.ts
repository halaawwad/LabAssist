import { ProjectWorkService } from "../../src/project-work/project-work.service";
import { Role } from "../../src/common/security/identity";

describe("project BOM", () => {
  const member = { id: "student", role: Role.STUDENT } as any;
  const input = { items: [{ catalogKey: "board", name: "Untrusted name", quantity: 2, role: "Control", reason: "Needed" }, { name: "Solar panel", quantity: 1, role: "Power", reason: "Needed" }] };
  let tx: any, work: ProjectWorkService;
  beforeEach(() => {
    tx = { $queryRaw: jest.fn(async (strings: TemplateStringsArray) => strings.join("?").includes("project_students") ? [{ id: "membership" }] : []), $executeRaw: jest.fn(async () => 1), catalog_parts: { findMany: jest.fn(async () => [{ key: "board", name_en: "Catalog Board" }]) } };
    work = new ProjectWorkService({ $transaction: (fn: any) => fn(tx) } as any);
  });
  it("rejects staff and nonmembers before reading or writing the BOM", async () => {
    expect(() => work.bom({ ...member, role: Role.SUPERVISOR }, "project")).toThrow();
    tx.$queryRaw.mockResolvedValue([]);
    await expect(work.saveBomSuggestions(member, "project", input)).rejects.toThrow("Project workspace not found");
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });
  it("saves verified catalog names and missing requirements in one transaction", async () => {
    await expect(work.saveBomSuggestions(member, "project", input)).resolves.toEqual({ saved: 2 });
    const calls = tx.$executeRaw.mock.calls;
    expect(calls).toHaveLength(3);
    expect(calls[1]).toContain("Catalog Board");
    expect(calls[1]).not.toContain("Untrusted name");
    expect(calls[2]).toContain("Solar panel");
  });
  it("rejects unknown catalog keys and stale or cross-project edits", async () => {
    tx.catalog_parts.findMany.mockResolvedValue([]);
    await expect(work.saveBomSuggestions(member, "project", input)).rejects.toThrow("no longer available");
    expect(tx.$executeRaw).not.toHaveBeenCalled();
    await expect(work.updateBomItem(member, "project", "other-item", { expectedRevision: 0, quantity: 3 })).rejects.toThrow("changed or was not found");
  });
});
