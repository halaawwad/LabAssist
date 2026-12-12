import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useMarketClient } from "@/lib/market/session";
import { useDebouncedValue, useMarketResource, usePagedResource } from "@/lib/market/useMarketData";
import type { FinanceBom } from "../../../../shared/contracts/project-finance";

export function BomPlanningControls({
  part,
  disabled,
  onReplace,
  onShop,
}: {
  part: FinanceBom;
  disabled: boolean;
  onReplace: (key: string) => Promise<boolean>;
  onShop: (variant: string, shop: "TECHNOLAB" | "PIC_INDUSTRIAL") => Promise<boolean>;
}) {
  const client = useMarketClient();
  const [mode, setMode] = useState<"" | "replace" | "shop">("");
  const [search, setSearch] = useState("");
  const [variant, setVariant] = useState("");
  const settled = useDebouncedValue(search.trim());
  const parts = usePagedResource(
    `replacement|${mode}|${settled}`,
    mode === "replace" && settled.length >= 2
      ? (cursor, signal) => client.parts({ search: settled, cursor, limit: 30 }, signal)
      : null,
    client,
  );
  const variants = usePagedResource(
    `bom-variants|${mode}|${part.catalogKey}`,
    mode === "shop" && part.catalogKey
      ? (cursor, signal) => client.variants(part.catalogKey!, { cursor, limit: 50 }, signal)
      : null,
    client,
  );
  const prices = useMarketResource(
    `bom-prices|${mode}|${variant}`,
    mode === "shop" && variant
      ? (signal) => client.shopPrices({ variantId: variant, quantity: 1 }, signal)
      : null,
    client,
  );
  return (
    <div className="mt-3 space-y-2 text-sm">
      {part.preferredShop && (
        <p>
          Selected reference: {part.preferredShop === "TECHNOLAB" ? "Technolab" : "PIC Industrial"}
          {part.referencePriceObservedAt
            ? ` · collected ${new Date(part.referencePriceObservedAt).toLocaleDateString()}`
            : ""}{" "}
          {part.referencePriceUrl && (
            <a className="underline" href={part.referencePriceUrl} target="_blank" rel="noreferrer">
              Shop link
            </a>
          )}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          disabled={disabled || part.missingQuantity === 0}
          onClick={() => setMode(mode === "replace" ? "" : "replace")}
        >
          Replace remaining
        </Button>
        <Button
          variant="secondary"
          disabled={disabled || !part.catalogKey}
          onClick={() => setMode(mode === "shop" ? "" : "shop")}
        >
          Choose shop
        </Button>
      </div>
      {mode === "replace" && (
        <div className="space-y-2">
          <label>
            Find replacement in catalog
            <input
              className="block w-full rounded-xl border border-border bg-background p-2"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          {parts.items.map((p) => (
            <div key={p.key} className="flex items-center gap-2">
              <span className="flex-1">
                {p.nameEn} · {p.key}
              </span>
              <Button
                disabled={disabled}
                onClick={() =>
                  void onReplace(p.key).then((ok) => {
                    if (ok) setMode("");
                  })
                }
              >
                Replace
              </Button>
            </div>
          ))}
          {parts.nextCursor && <Button onClick={parts.loadMore}>More results</Button>}
          {parts.status === "error" && <p role="alert">Could not load catalog results.</p>}
          <p className="text-xs">
            Only the remaining quantity is replaced. Purchases remain in history.
          </p>
        </div>
      )}
      {mode === "shop" && (
        <div className="space-y-2">
          <label>
            Exact component variant
            <select
              className="block w-full rounded-xl border border-border bg-background p-2"
              value={variant}
              onChange={(e) => setVariant(e.target.value)}
            >
              <option value="">Choose variant</option>
              {variants.items
                .filter((v) => v.exact)
                .map((v) => (
                  <option key={v.id} value={v.id}>
                    {[v.manufacturer, v.modelNumber, v.packageOrRevision]
                      .filter(Boolean)
                      .join(" · ")}
                  </option>
                ))}
            </select>
          </label>
          {variants.nextCursor && <Button onClick={variants.loadMore}>More variants</Button>}
          {prices.data?.localShops.map((offer) => (
            <div key={offer.shop} className="flex flex-wrap items-center gap-2">
              <span className="flex-1">
                {offer.shop === "TECHNOLAB" ? "Technolab" : "PIC Industrial"}:{" "}
                {offer.price && offer.currency
                  ? `${offer.price} ${offer.currency}`
                  : "No reference price"}
                {offer.observedAt &&
                  ` · collected ${new Date(offer.observedAt).toLocaleDateString()}`}
              </span>
              <Button
                disabled={disabled || !offer.price}
                onClick={() =>
                  void onShop(variant, offer.shop).then((ok) => {
                    if (ok) setMode("");
                  })
                }
              >
                Select
              </Button>
            </div>
          ))}
          {prices.status === "error" && <p role="alert">Could not load stored prices.</p>}
          <p className="text-xs">
            Only a stored single-unit price in the project currency can be selected.
          </p>
        </div>
      )}
    </div>
  );
}
