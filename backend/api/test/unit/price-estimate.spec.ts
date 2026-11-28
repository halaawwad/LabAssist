import { PriceEstimateService } from "../../src/suggest/price-estimate.service";
import * as engine from "../../src/suggest/aiEngine";

describe("batched price estimates", () => {
  const db = { catalog_parts: { findMany: jest.fn(async () => [{ key: "board", name_en: "Board", revision: 1 }]) } };
  const key = process.env.GEMINI_API_KEY;
  afterEach(() => { process.env.GEMINI_API_KEY = key; jest.restoreAllMocks(); });
  it("batches unresolved items, validates output and caches by item", async () => {
    process.env.GEMINI_API_KEY = "test";
    jest.spyOn(engine, "createAiClient").mockReturnValue({} as any);
    const generate = jest.spyOn(engine, "generateStructured").mockImplementation(async (_call, request: any) => request.validate({ estimates: [
      { id: "catalog:board", low: 10, high: 20 }, { id: "missing:Solar panel", low: 30, high: 60 },
      { id: "catalog:invented", low: 1, high: 2 }, { id: "catalog:board", low: -1, high: 2 },
    ] }) as any);
    const service = new PriceEstimateService(db as any);
    const first = await service.estimate(["board"], ["Solar panel"]);
    expect(first.estimates).toHaveLength(2);
    expect(first.estimates.every(x => x.currency === "ILS")).toBe(true);
    await service.estimate(["board"], ["Solar panel"]);
    expect(generate).toHaveBeenCalledTimes(1);
  });
  it("does not cache a missing estimate, so a later request can recover", async () => {
    process.env.GEMINI_API_KEY = "test";
    jest.spyOn(engine, "createAiClient").mockReturnValue({} as any);
    const generate = jest.spyOn(engine, "generateStructured").mockResolvedValueOnce([] as any).mockResolvedValueOnce([{ id: "catalog:board", low: 10, high: 20 }] as any);
    const service = new PriceEstimateService(db as any);
    expect((await service.estimate(["board"], [])).estimates).toHaveLength(0);
    expect((await service.estimate(["board"], [])).estimates).toHaveLength(1);
    expect(generate).toHaveBeenCalledTimes(2);
  });

});
