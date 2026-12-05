import { ProjectFinanceService } from "../../src/project-finance/project-finance.service";
import { Role } from "../../src/common/security/identity";
const actor = { id: "00000000-0000-4000-8000-000000000001", role: Role.STUDENT } as any;
const project = "00000000-0000-4000-8000-000000000002",
  item = "00000000-0000-4000-8000-000000000003";
function fixture(rows: unknown[][]) {
  const query = jest.fn(async () => rows.shift() ?? []);
  const execute = jest.fn(async () => 1);
  const tx = { $queryRaw: query, $executeRaw: execute };
  return {
    query,
    execute,
    service: new ProjectFinanceService({ $transaction: async (fn: any) => fn(tx) } as any),
  };
}
describe("BOM catalog planning", () => {
  it("replaces only the unacquired quantity and preserves the original row", async () => {
    const f = fixture([
      [{ read_only: false }],
      [
        {
          revision: 2,
          name: "Old",
          is_needed: true,
          quantity_required: 5,
          owned_quantity: 1,
          acquired: 2,
        },
      ],
      [{ name_en: "Replacement" }],
      [{ id: "new", revision: 0 }],
    ]);
    await expect(
      f.service.replaceBom(actor, project, item, {
        expectedRevision: 2,
        catalogKey: "replacement",
      }),
    ).resolves.toEqual({ id: "new", revision: 0 });
    const insert = f.query.mock.calls[3] as unknown as [TemplateStringsArray, ...unknown[]];
    expect(insert.slice(1)).toContain(2);
    expect(
      f.execute.mock.calls.some((call: any) => String(call[0]).includes("is_needed=false")),
    ).toBe(true);
  });
  it("selects only a stored price for the matched variant and project currency", async () => {
    const f = fixture([
      [{ read_only: false }],
      [{ revision: 3, catalog_key: "sensor", currency: "ILS" }],
      [{ price: "12.50", observed_at: new Date("2026-01-01Z"), source_url: null }],
      [{ id: item, revision: 4 }],
    ]);
    await f.service.selectShop(actor, project, item, {
      expectedRevision: 3,
      variantId: item,
      shop: "TECHNOLAB",
    });
    const sql = f.query.mock.calls[2] as unknown as [TemplateStringsArray, ...unknown[]];
    expect(sql[0].join("?")).toContain("v.part_key=");
    expect(sql.slice(1)).toContain("ILS");
    const update = f.query.mock.calls[3] as unknown as [TemplateStringsArray, ...unknown[]];
    expect(update.slice(1)).toContain("12.50");
  });
  it("rejects stale replacement before changing history", async () => {
    const f = fixture([
      [{ read_only: false }],
      [
        {
          revision: 4,
          name: "Old",
          is_needed: true,
          quantity_required: 1,
          owned_quantity: 0,
          acquired: 0,
        },
      ],
    ]);
    await expect(
      f.service.replaceBom(actor, project, item, {
        expectedRevision: 3,
        catalogKey: "replacement",
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(f.execute).toHaveBeenCalledTimes(1);
  });
});
