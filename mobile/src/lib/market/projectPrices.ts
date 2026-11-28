// Mirrors frontend/student/src/lib/market/projectPrices.ts (the market libraries are kept per app).
import type { Variant } from "./client";
import type { ShopPriceComparison } from "./shopPrices";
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

/** Match the finance ledger: round each quantity × unit-price line to cents. */
export function linePriceCents(unitPrice: number, quantity: number): number {
  const cents = Math.round(unitPrice * 100);
  const thousandths = Math.round(quantity * 1000);
  return Math.floor((cents * thousandths + 500) / 1000);
}

type CostItem = { name: string; quantity: number };
/** Same totals as the Student Web analysis: verified ILS lines, then AI ranges for unpriced lines. */
export function summarizeCost(
  parts: (CostItem & { key: string })[],
  missing: CostItem[],
  prices: Record<string, SelectedPrice | null | undefined>,
  estimates: Record<string, PriceEstimate | undefined>,
) {
  let verified = 0,
    low = 0,
    high = 0;
  const other: Record<string, number> = {},
    unpriced: CostItem[] = [];
  let hasVerified = false,
    hasEstimates = false;
  const estimate = (item: CostItem, value: PriceEstimate | undefined) => {
    if (!value) return void unpriced.push(item);
    hasEstimates = true;
    low += linePriceCents(value.low, item.quantity);
    high += linePriceCents(value.high, item.quantity);
  };
  for (const part of parts) {
    const price = prices[part.key];
    if (price?.currency === "ILS") {
      hasVerified = true;
      verified += linePriceCents(price.amount, part.quantity);
    } else if (price) {
      other[price.currency] = (other[price.currency] ?? 0) + linePriceCents(price.amount, part.quantity);
      unpriced.push(part);
    } else estimate(part, estimates[`catalog:${part.key}`]);
  }
  for (const item of missing) estimate(item, estimates[`missing:${item.name}`]);
  return {
    verified: verified / 100,
    estimateLow: low / 100,
    estimateHigh: high / 100,
    other: Object.fromEntries(Object.entries(other).map(([currency, cents]) => [currency, cents / 100])),
    hasVerified,
    hasEstimates,
    unpriced,
  };
}
