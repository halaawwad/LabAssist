// Test-only fixtures for the AI BOM cost summary. Not real shop prices or AI estimates.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const vm = require("node:vm");
function load(file) {
  const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  const local = (name) =>
    name.startsWith("./") ? load(`src/lib/market/${name.slice(2)}.ts`) : require(name);
  vm.runInThisContext(`(function(exports,require,module){${code}\n})`)(mod.exports, local, mod);
  return mod.exports;
}
const { selectPrice, summarizeCost, formatPriceRange, linePriceCents } = load(
  "src/lib/market/projectPrices.ts",
);
const now = new Date().toISOString();
const shop = (name, price, o = {}) => ({
  shop: name,
  priceStatus: "PRICE_FOUND",
  availability: "IN_STOCK",
  price,
  currency: "ILS",
  sourceUrl: `https://fixture.test/${name}`,
  observedAt: now,
  lastSuccessfulCheck: now,
  stale: false,
  offerId: "o",
  ...o,
});
const variant = (id) => ({ id, exact: true, manufacturer: "M", modelNumber: id, packageOrRevision: null });

test("selects the cheapest in-stock local ILS offer with its clickable source", () => {
  const price = selectPrice([
    {
      variant: variant("v1"),
      comparison: {
        localShops: [shop("TECHNOLAB", "45.00"), shop("PIC_INDUSTRIAL", "42.50"), shop("TECHNOLAB", "1.00", { availability: "OUT_OF_STOCK" })],
        globalFallbackEligible: false,
        globalReference: null,
      },
    },
  ]);
  assert.equal(price.amount, 42.5);
  assert.equal(price.source, "PIC Industrial");
  assert.equal(price.url, "https://fixture.test/PIC_INDUSTRIAL");
});

test("returns no verified price when no shop has evidence", () => {
  const empty = { localShops: [shop("TECHNOLAB", null, { priceStatus: "NO_MATCH", offerId: null })], globalFallbackEligible: false, globalReference: null };
  assert.equal(selectPrice([{ variant: variant("v1"), comparison: empty }]), null);
});

test("combines verified subtotals with AI estimate ranges and lists unpriced items", () => {
  const verified = { kind: "verified", amount: 12.335, currency: "ILS" };
  const usd = { kind: "verified", amount: 3, currency: "USD" };
  const cost = summarizeCost(
    [
      { key: "a", name: "A", quantity: 2 },
      { key: "b", name: "B", quantity: 1 },
      { key: "c", name: "C", quantity: 3 },
      { key: "d", name: "D", quantity: 1 },
    ],
    [{ name: "Solar panel", quantity: 2 }, { name: "Battery", quantity: 1 }],
    { a: verified, b: usd, c: null },
    {
      "catalog:c": { id: "catalog:c", low: 1, high: 2, currency: "ILS", estimatedAt: now },
      "missing:Solar panel": { id: "missing:Solar panel", low: 10, high: 15.5, currency: "ILS", estimatedAt: now },
      "catalog:a": { id: "catalog:a", low: 99, high: 99, currency: "ILS", estimatedAt: now },
    },
  );
  assert.equal(cost.verified, 24.68); // 12.34 × 2, rounded per line like the ledger
  assert.deepEqual(cost.other, { USD: 3 });
  assert.equal(cost.estimateLow, 23); // 1 × 3 + 10 × 2; verified parts ignore estimates
  assert.equal(cost.estimateHigh, 37);
  assert.ok(cost.hasVerified && cost.hasEstimates);
  assert.deepEqual(cost.unpriced.map((x) => x.name), ["B", "D", "Battery"]);
});

test("formats ranges and line totals in cents", () => {
  assert.equal(formatPriceRange(5, 5), "5.00 ILS");
  assert.equal(formatPriceRange(1, 2.5), "1.00 - 2.50 ILS");
  assert.equal(linePriceCents(0.1, 3), 30);
});
