import type { Variant } from "@/lib/market/client";
import type { ShopPriceComparison } from "@/lib/market/shopPrices";
export type SelectedPrice = {
  kind: "verified";
  amount: number;
  currency: string;
  source: string;
  observedAt: string | null;
  checkedAt: string | null;
  stale: boolean;
  variant: Variant;
  url: string | null;
};
export type PriceEstimate = {
  id: string;
  low: number;
  high: number;
  currency: "ILS";
  estimatedAt: string;
};
const amount = (value: string | null) =>
  value !== null && value.trim() !== "" && Number.isFinite(Number(value)) && Number(value) >= 0
    ? Number(value)
    : null;
/** Never rank prices across variants or currencies: choose the first exact variant with evidence. */
export function selectPrice(
  rows: { variant: Variant; comparison: ShopPriceComparison }[],
): SelectedPrice | null {
  const sorted = [...rows].sort((a, b) => a.variant.id.localeCompare(b.variant.id));
  for (const { variant, comparison } of sorted) {
    const valid = comparison.localShops.filter(
      (p) =>
        p.priceStatus === "PRICE_FOUND" &&
        p.offerId &&
        p.currency &&
        amount(p.price) !== null &&
        p.availability !== "OUT_OF_STOCK" &&
        p.availability !== "COMING_SOON",
    );
    const currency = valid.find((p) => p.currency === "ILS")?.currency ?? valid[0]?.currency;
    const choices = valid
      .filter((p) => p.currency === currency)
      .sort((a, b) => amount(a.price)! - amount(b.price)!);
    const selected = choices[0];
    if (selected)
      return {
        kind: "verified",
        amount: amount(selected.price)!,
        currency: selected.currency!,
        source: selected.shop === "TECHNOLAB" ? "Technolab" : "PIC Industrial",
        observedAt: selected.observedAt,
        checkedAt: selected.lastSuccessfulCheck ?? null,
        stale: selected.stale,
        variant,
        url: selected.sourceUrl,
      };
  }
  for (const { variant, comparison } of sorted) {
    const ref = comparison.globalFallbackEligible && comparison.globalReference;
    if (ref && amount(ref.price) !== null && ref.currency)
      return {
        kind: "verified",
        amount: amount(ref.price)!,
        currency: ref.currency,
        source: ref.supplier,
        observedAt: ref.observedAt,
        checkedAt: ref.observedAt,
        stale: !ref.observedAt || Date.now() - Date.parse(ref.observedAt) > 86400000,
        variant,
        url: ref.url,
      };
  }
  return null;
}

export function formatPriceRange(low: number, high: number): string {
  const a = low.toFixed(2),
    b = high.toFixed(2);
  return `${a === b ? a : `${a} - ${b}`} ILS`;
}
