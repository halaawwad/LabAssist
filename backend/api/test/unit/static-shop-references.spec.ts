import { PriceSyncService } from "../../src/price-sync.service";
import { Role } from "../../src/common/security/identity";

describe("static shop references", () => {
  it("returns each stored reference with its collection date without fetching", async () => {
    const query = jest.fn(async (sql: TemplateStringsArray, ...values: unknown[]) => {
      const text = sql.join("?");
      if (text.includes("communication_actor")) return [{ ok: true }];
      if (text.includes("part_variant_exact")) return [{ exact: true }];
      if (text.includes("shop_price_outcomes")) {
        const shop = values[0];
        return [{ price: shop === "TECHNOLAB" ? "15.00" : "12.00", currency: "ILS", source_url: shop === "TECHNOLAB" ? "https://technolab.ps/product" : null, observed_at: new Date("2026-11-01T00:00:00Z"), offer_id: "offer" }];
      }
      return [];
    });
    const fetch = jest.spyOn(global, "fetch");
    const service = new PriceSyncService({ $queryRaw: query } as any);
    const result = await service.compare({ id: "00000000-0000-4000-8000-000000000001", role: Role.STUDENT } as any, { variantId: "00000000-0000-4000-8000-000000000002", quantity: 1 });
    expect(result.localShops).toMatchObject([{ price: "15.00", observedAt: "2026-11-01T00:00:00.000Z", sourceUrl: "https://technolab.ps/product", availability: null }, { price: "12.00", sourceUrl: "https://picindustrial.com.ps/" }]);
    expect(fetch).not.toHaveBeenCalled();
    fetch.mockRestore();
  });
});
