import { describe, expect, it, vi } from "vitest";
import { hasStoredLocalPrice } from "../../../../shared/project-work/localPriceAvailability";
describe("global estimate guard", () => {
  it("checks all exact variants and suppresses a global estimate when a stored local price exists", async () => {
    const variants = vi
      .fn()
      .mockResolvedValueOnce({ items: [{ id: "inexact", exact: false }], nextCursor: "next" })
      .mockResolvedValueOnce({ items: [{ id: "exact", exact: true }], nextCursor: null });
    const shopPrices = vi
      .fn()
      .mockResolvedValue({ localShops: [{ priceStatus: "PRICE_FOUND", price: "4.00" }] });
    expect(await hasStoredLocalPrice({ variants, shopPrices }, "part")).toBe(true);
    expect(variants).toHaveBeenCalledTimes(2);
    expect(shopPrices).toHaveBeenCalledTimes(1);
  });
  it("reports no local price without calling AI", async () => {
    const variants = vi.fn().mockResolvedValue({ items: [], nextCursor: null });
    const shopPrices = vi.fn();
    expect(await hasStoredLocalPrice({ variants, shopPrices }, "part")).toBe(false);
    expect(shopPrices).not.toHaveBeenCalled();
  });
});
