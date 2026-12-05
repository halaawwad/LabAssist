import { PriceEstimateService } from "../../src/suggest/price-estimate.service";
import * as engine from "../../src/suggest/aiEngine";

describe("batched price estimates", () => {
  const records = new Map<string, any>();
  const db = {
    $queryRaw: async (_sql: TemplateStringsArray, identity: string) => records.has(identity) ? [records.get(identity)] : [],
    catalog_parts: {
      findMany: jest.fn(async () => [{ key: "board", name_en: "Board", revision: 1 }]),
    },
    $transaction: async (fn: any) =>
      fn({
        $executeRaw: async () => 1,
        $queryRaw: async (sql: TemplateStringsArray, ...args: any[]) => {
          const text = sql.join("?");
          if (text.includes("SELECT identity_key"))
            return args[0].flatMap((key: string) => (records.has(key) ? [records.get(key)] : []));
          if (text.includes("INSERT INTO")) {
            const missing = text.includes("project_analysis_missing_estimates");
            const row = {
              identity_key: args[0],
              low_ils: String(args[missing ? 1 : 3]),
              high_ils: String(args[missing ? 2 : 4]),
              generated_at: new Date(args[missing ? 3 : 5]),
            };
            records.set(args[0], row);
            return [row];
          }
          return [];
        },
      }),
  };
  beforeEach(() => records.clear());
  const key = process.env.GEMINI_API_KEY;
  afterEach(() => {
    process.env.GEMINI_API_KEY = key;
    jest.restoreAllMocks();
  });
  it("reads stored estimates without generating missing ones", async () => {
    const generate = jest.spyOn(engine, "generateStructured");
    const service = new PriceEstimateService(db as any);
    expect((await service.stored("catalog:board")).estimate).toBeNull();
    records.set("catalog:board", { identity_key: "catalog:board", low_ils: "10.00", high_ils: "20.00", generated_at: new Date("2026-01-01T00:00:00Z") });
    expect((await service.stored("catalog:board")).estimate).toMatchObject({ low: 10, high: 20, currency: "ILS" });
    expect(generate).not.toHaveBeenCalled();
  });
  it("batches unresolved items, validates output and caches by item", async () => {
    process.env.GEMINI_API_KEY = "test";
    jest.spyOn(engine, "createAiClient").mockReturnValue({} as any);
    const generate = jest.spyOn(engine, "generateStructured").mockImplementation(
      async (_call, request: any) =>
        request.validate({
          estimates: [
            { id: "catalog:board", low: 10, high: 20 },
            { id: "missing:Solar panel", low: 30, high: 60 },
            { id: "catalog:invented", low: 1, high: 2 },
            { id: "catalog:board", low: -1, high: 2 },
          ],
        }) as any,
    );
    const service = new PriceEstimateService(db as any);
    const first = await service.estimate(["board"], ["Solar panel"]);
    expect(first.estimates).toHaveLength(2);
    expect(first.estimates.every((x) => x.currency === "ILS")).toBe(true);
    const anotherProcess = new PriceEstimateService(db as any);
    await anotherProcess.estimate(["board"], ["  solar   panel  "]);
    expect(generate).toHaveBeenCalledTimes(1);
  });
  it("does not cache a missing estimate, so a later request can recover", async () => {
    process.env.GEMINI_API_KEY = "test";
    jest.spyOn(engine, "createAiClient").mockReturnValue({} as any);
    const generate = jest
      .spyOn(engine, "generateStructured")
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([{ id: "catalog:board", low: 10, high: 20 }] as any);
    const service = new PriceEstimateService(db as any);
    expect((await service.estimate(["board"], [])).estimates).toHaveLength(0);
    expect((await service.estimate(["board"], [])).estimates).toHaveLength(1);
    expect(generate).toHaveBeenCalledTimes(2);
  });
});
