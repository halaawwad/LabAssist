import { useState } from "react";
import { useMarketClient } from "@/lib/market/session";
import { useMarketResource, usePagedResource } from "@/lib/market/useMarketData";
import { webClient } from "../../../../../shared/auth/web-session";
import { GlobalPriceEstimate } from "./GlobalPriceEstimate";

type Stored = { estimate: { id: string; low: number; high: number; estimatedAt: string } | null };
export function CatalogPrice({ partKey }: { partKey: string }) {
  const client = useMarketClient();
  const [chosen, setChosen] = useState("");
  const variants = usePagedResource(
    `spotlight:${partKey}`,
    (cursor, signal) => client.variants(partKey, { limit: 50, cursor }, signal),
    client,
  );
  const exact = variants.items.filter((v) => v.exact);
  const variantId = chosen || (!variants.nextCursor && exact.length === 1 ? exact[0]!.id : "");
  const prices = useMarketResource(
    `spotlight-price:${variantId}`,
    variantId ? (signal) => client.shopPrices({ variantId, quantity: 1 }, signal) : null,
    client,
  );
  const localRows = (prices.data?.variantId === variantId ? prices.data.localShops : []).filter(
    (p) =>
      p.priceStatus === "PRICE_FOUND" &&
      p.price !== null &&
      !!p.currency &&
      Number.isFinite(Number(p.price)) &&
      Number(p.price) >= 0,
  );
  const currencies = new Set(localRows.map((p) => p.currency));
  const local =
    currencies.size === 1
      ? [...localRows].sort((a, b) => Number(a.price) - Number(b.price))[0]
      : undefined;
  const hasLocal = localRows.length > 0;
  const identity = variantId
    ? `variant:${variantId}`
    : !exact.length && !variants.nextCursor
      ? `catalog:${partKey}`
      : "";
  const stored = useMarketResource(
    `stored-estimate:${identity}:${variants.status}:${prices.status}:${hasLocal}`,
    identity &&
      variants.status === "ready" &&
      (!variantId || prices.status === "ready") &&
      !hasLocal
      ? () =>
          webClient(import.meta.env).authorizedRequest<Stored>(
            `/project-analysis/price-estimates/stored?identity=${encodeURIComponent(identity)}`,
          )
      : null,
    client,
  );
  return (
    <div className="space-y-2 text-xs" aria-label="Component price">
      {exact.length > 1 && (
        <label>
          Exact identity
          <select
            className="glass-inset w-full rounded-lg p-2"
            value={chosen}
            onChange={(e) => setChosen(e.target.value)}
          >
            <option value="">Choose an exact variant</option>
            {exact.map((v) => (
              <option key={v.id} value={v.id}>
                {[v.manufacturer, v.modelNumber, v.packageOrRevision].filter(Boolean).join(" · ")}
              </option>
            ))}
          </select>
        </label>
      )}
      {variants.nextCursor && (
        <button type="button" onClick={variants.loadMore}>
          Load more variants
        </button>
      )}
      {currencies.size > 1 && <p>Local prices use different currencies; see comparison.</p>}
      {local && (
        <a
          className="font-bold text-green-700 underline"
          href={
            local.sourceUrl ||
            (local.shop === "TECHNOLAB" ? "https://technolab.ps/" : "https://picindustrial.com.ps/")
          }
          target="_blank"
          rel="noopener noreferrer"
        >
          {Number(local.price).toFixed(2)} {local.currency} ·{" "}
          {local.shop === "TECHNOLAB" ? "Technolab" : "PIC Industrial"}
        </a>
      )}
      {!hasLocal && stored.data?.estimate?.id === identity && (
        <p>
          Estimated Global Price: {stored.data.estimate.low.toFixed(2)}–
          {stored.data.estimate.high.toFixed(2)} ILS
        </p>
      )}
      {!hasLocal &&
        identity &&
        stored.status === "ready" &&
        stored.data?.estimate?.id !== identity && (
          <GlobalPriceEstimate key={identity} {...(variantId ? { variantId } : { partKey })} />
        )}
      {(variants.status === "error" || prices.status === "error" || stored.status === "error") && (
        <p>Price unavailable.</p>
      )}
    </div>
  );
}
