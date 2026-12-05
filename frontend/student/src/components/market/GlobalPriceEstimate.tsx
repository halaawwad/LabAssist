import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useMarketClient } from "@/lib/market/session";
import { webClient } from "../../../../../shared/auth/web-session";
import { hasStoredLocalPrice } from "../../../../../shared/project-work/localPriceAvailability";
export function GlobalPriceEstimate({
  partKey,
  variantId,
}: {
  partKey?: string;
  variantId?: string;
}) {
  const client = useMarketClient();
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState("");
  async function estimate() {
    setLoading(true);
    setResult("");
    try {
      if (
        variantId
          ? (await client.shopPrices({ variantId, quantity: 1 })).localShops.some(
              (row) => row.priceStatus === "PRICE_FOUND" && row.price !== null,
            )
          : partKey && (await hasStoredLocalPrice(client, partKey))
      ) {
        setResult("A local reference price is available above.");
        return;
      }
      const response = await webClient(import.meta.env).authorizedRequest<{
        estimates: { low: number; high: number; currency: string; estimatedAt: string }[];
      }>("/project-analysis/price-estimates", "POST", {
        catalogKeys: partKey && !variantId ? [partKey] : [],
        missingNames: [],
        variantIds: variantId ? [variantId] : [],
      });
      const price = response.estimates[0];
      setResult(
        price
          ? `Estimated Global Price${variantId ? " for this variant" : " (component-level, not variant-specific)"}: ${price.low.toFixed(2)}–${price.high.toFixed(2)} ILS per unit · estimated ${new Date(price.estimatedAt).toLocaleDateString()}`
          : "Estimated Global Price unavailable for this component.",
      );
    } catch {
      setResult("Estimated Global Price unavailable. Please try again.");
    } finally {
      setLoading(false);
    }
  }
  return (
    <div className="space-y-2 text-xs">
      <Button variant="secondary" disabled={loading} onClick={() => void estimate()}>
        {loading ? "Checking…" : "Check Estimated Global Price"}
      </Button>
      {result && <p role="status">{result}</p>}
    </div>
  );
}
