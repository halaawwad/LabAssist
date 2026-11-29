import { purchaseDraft, PurchaseAIService } from "../../src/project-finance/purchase-ai.service";
const raw = {
  name: "Resistor",
  quantity: 2,
  amount: "15",
  basis: "unit",
  currency: "ILS",
  seller: null,
  date: null,
  itemCount: 1,
};
const parse = (r: unknown) =>
  purchaseDraft(r, "spoken text", "ILS", "2026-11-28", [{ id: "trusted-id", name: "Resistor" }]);
describe("Purchase assistant review drafts", () => {
  it("maps exact known names without accepting model-generated database ids", () => {
    expect(parse({ ...raw, bomItemId: "forged" })).toMatchObject({
      bomItemId: "trusted-id",
      quantity: 2,
      unitPrice: "15",
      questions: [],
    });
  });
  it("computes explicit totals using exact cents", () => {
    expect(parse({ ...raw, amount: "0.30", basis: "total" }).unitPrice).toBe("0.15");
  });
  it("does not guess an ambiguous amount or unknown quantity", () => {
    expect(parse({ ...raw, basis: "unknown" }).unitPrice).toBeNull();
    expect(parse({ ...raw, quantity: null }).quantity).toBeNull();
  });
  it("does not round an indivisible total or convert currencies", () => {
    expect(parse({ ...raw, amount: "0.03", basis: "total" }).unitPrice).toBeNull();
    expect(parse({ ...raw, currency: "USD" }).questions.length).toBeGreaterThan(0);
  });
  it("requires review for multiple items and missing currency", () => {
    expect(parse({ ...raw, itemCount: 2 }).questions.length).toBeGreaterThan(0);
    expect(parse({ ...raw, currency: null }).questions.length).toBeGreaterThan(0);
  });
  it("does not invent a match, quantity, money or date", () => {
    const d = parse({ ...raw, name: "Unknown", quantity: -3, amount: "NaN", date: "2026-02-31" });
    expect(d).toMatchObject({
      bomItemId: "",
      quantity: null,
      unitPrice: null,
      purchasedOn: "2026-11-28",
    });
    expect(d.questions.length).toBeGreaterThan(0);
  });
  it("surfaces invalid output rather than fabricating a purchase", () => {
    expect(() => parse({})).toThrow();
  });
  it("never calls the provider if project access fails", async () => {
    const provider = { extract: jest.fn() };
    const ai = new PurchaseAIService(
      { read: jest.fn().mockRejectedValue(Error("denied")) } as any,
      provider as any,
    );
    await expect(ai.preview({ id: "a" } as any, "p", "text")).rejects.toThrow("denied");
    expect(provider.extract).not.toHaveBeenCalled();
  });
  it("blocks read-only projects before sending data outside", async () => {
    const provider = { extract: jest.fn() };
    const ai = new PurchaseAIService(
      { read: async () => ({ readOnly: true }) } as any,
      provider as any,
    );
    await expect(ai.preview({ id: "a" } as any, "p", "text")).rejects.toThrow("read-only");
    expect(provider.extract).not.toHaveBeenCalled();
  });
});

it("shows two items for 15 as total 15 and unit price 7.50", () => {
  expect(parse({ ...raw, basis: "total", amount: "15" })).toMatchObject({
    quantity: 2,
    unitPrice: "7.50",
    total: "15.00",
  });
});

it("preserves every purchased item and sums multi-item totals exactly", () => {
  const d = parse({
    items: [
      { ...raw, name: "Transistor", quantity: 1, amount: "70", basis: "total" },
      { ...raw, name: "Arduino", quantity: 1, amount: "60", basis: "total" },
      { ...raw, name: "Raspberry Pi", quantity: 1, amount: "190", basis: "total" },
    ],
    seller: null,
    date: null,
  });
  expect(d.lines).toHaveLength(3);
  expect(d.total).toBe("320.00");
  expect(d.canApply).toBe(true);
});
it("blocks a mixed-currency purchase without converting or hiding an item", () => {
  const d = parse({
    items: [{ ...raw }, { ...raw, name: "Arduino", currency: "USD" }],
    seller: null,
    date: null,
  });
  expect(d.lines).toHaveLength(2);
  expect(d.total).toBeNull();
  expect(d.canApply).toBe(false);
});
