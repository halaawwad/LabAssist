import { describe, expect, it } from "vitest";
import { selectPrice, formatPriceRange } from "@/lib/market/projectPrices";
import type { Variant } from "@/lib/market/client";
import type { ShopPriceComparison } from "@/lib/market/shopPrices";
const variant = (id: string) => ({ id, exact: true, partKey: "part" }) as Variant;
const local = (shop: string, price: string, currency = "ILS") => ({
  shop,
  price,
  currency,
  priceStatus: "PRICE_FOUND",
  offerId: shop,
  availability: "IN_STOCK",
  observedAt: "2026-11-28",
  stale: false,
});
const row = (id: string, localShops: unknown[], ref: unknown = null) => ({
  variant: variant(id),
  comparison: {
    localShops,
    globalFallbackEligible: !!ref,
    globalReference: ref,
  } as ShopPriceComparison,
});
describe("project price selection", () => {
  it("prioritizes local prices and compares only within one variant and currency", () => {
    const price = selectPrice([
      row("a", [], { supplier: "External", price: "1", currency: "ILS", observedAt: "2026-11-28" }),
      row("b", [
        local("TECHNOLAB", "12"),
        local("PIC_INDUSTRIAL", "9"),
        local("TECHNOLAB", "1", "USD"),
      ]),
      row("c", [local("TECHNOLAB", "2")]),
    ]);
    expect(price).toMatchObject({
      amount: 9,
      currency: "ILS",
      source: "PIC Industrial",
      variant: { id: "b" },
    });
  });
  it("shows equal range endpoints only once", () => {
    expect(formatPriceRange(142, 142)).toBe("142.00 ILS");
    expect(formatPriceRange(142, 160)).toBe("142.00 - 160.00 ILS");
  });
  it("uses an eligible external reference when no local price exists", () => {
    const price = selectPrice([
      row("a", [], {
        supplier: "Supplier",
        price: "8",
        currency: "USD",
        observedAt: "2020-01-01",
        url: "https://example.com",
      }),
    ]);
    expect(price).toMatchObject({ amount: 8, currency: "USD", source: "Supplier", stale: true });
  });
});
