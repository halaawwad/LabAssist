import { verifiedPrice } from "../../src/project-finance/purchase-evidence";
import { purchaseDraft } from "../../src/project-finance/purchase-ai.service";
describe("Spoken electrical specifications versus prices", () => {
  it("corrects a misread 600 from an exact price quote", () => {
    expect(
      verifiedPrice(
        { amount: "50", basis: "total", priceEvidence: "بستمية شيكل" },
        "اشتريت رازبري باي بستمية شيكل",
      ).amount,
    ).toBe("600.00");
  });
  it("does not accept voltage as a price even when the model invents a price", () => {
    expect(
      verifiedPrice(
        { amount: "5", basis: "unit", currency: "ILS", priceEvidence: "خمسة بولت" },
        "سبع بطاريات خمسة بولت",
      ),
    ).toMatchObject({ amount: null, currency: null, basis: "unknown" });
  });
  it("rejects a fabricated quote not present in the speech text", () => {
    expect(
      verifiedPrice(
        { amount: "70", basis: "total", priceEvidence: "بسبعين شيكل" },
        "اشتريت بطارية خمسة فولت",
      ).amount,
    ).toBeNull();
  });
  it("keeps resistor values in labels and blocks saving the batch until the battery price exists", () => {
    const transcript =
      "مقاومة ميتان وعشرين بستة شيكل، ومقاومة ألف بستة شيكل، وسبع بطاريجات خمسة بولت";
    const d = purchaseDraft(
      {
        items: [
          {
            name: "Resistor 220 ohm",
            quantity: 1,
            amount: "6",
            basis: "total",
            currency: "ILS",
            priceEvidence: "بستة شيكل",
          },
          {
            name: "Resistor 1k ohm",
            quantity: 1,
            amount: "6",
            basis: "total",
            currency: "ILS",
            priceEvidence: "بستة شيكل",
          },
          {
            name: "Battery 5V",
            quantity: 7,
            amount: "5",
            basis: "unit",
            currency: "ILS",
            priceEvidence: "خمسة بولت",
          },
        ],
        seller: null,
        date: null,
      },
      transcript,
      "ILS",
      "2026-11-28",
      [],
    );
    expect(d.lines[0]).toMatchObject({ label: "Resistor 220 ohm", quantity: 1, unitPrice: "6.00" });
    expect(d.lines[1]).toMatchObject({ label: "Resistor 1k ohm", quantity: 1, unitPrice: "6.00" });
    expect(d.lines[2]).toMatchObject({ label: "Battery 5V", quantity: 7, unitPrice: null });
    expect(d.total).toBeNull();
  });
  it.each([["بشكل", "1.00"], ["بشكلين", "2.00"], ["بشيكل", "1.00"], ["بشيكلين", "2.00"]])("understands an explicitly singular or dual shekel price %s", (quote, amount) => {
    expect(verifiedPrice({ amount: null, basis: "unknown", quantity: 1, currency: null, priceEvidence: quote }, "مقاومة عشر اوم " + quote)).toMatchObject({ amount, basis: "total", currency: "ILS" });
  });
  it("accepts numerically equivalent ASR spellings but never a price absent from speech", () => {
    expect(verifiedPrice({ amount: "60", basis: "total", quantity: 1, currency: "ILS", priceEvidence: "ستين شيكل" }, "اشتريت اردوينو بستين شكل")).toMatchObject({ amount: "60.00" });
    expect(verifiedPrice({ amount: "70", basis: "total", priceEvidence: "سبعين شيكل" }, "اشتريت اردوينو بستين شكل").amount).toBeNull();
  });
  it("preserves separate electrical specs while totaling all six spoken purchases", () => {
    const quotes = ["بستين شكل", "بخمسين شكل", "بستين شكل", "بشكل", "بشكلين", "بخمسة شكل"];
    const names = ["Arduino Omega", "Arduino Uno", "Power supply 12V 5A", "Resistor 10 ohm", "Resistor 100 ohm", "Transistor"];
    const raw = { items: names.map((name, i) => ({ name, quantity: 1, amount: null, basis: "unknown", currency: null, priceEvidence: quotes[i] })), date: null, seller: null };
    const text = "اشتريت أردوين أوميجا بستين شكل، وأردوين أونو بخمسين شكل، باور سابلاي 12 فولت خمسة أمبير بستين شكل، ومقاومة عشر أوم بشكل، ومقاومة مئة أوم بشكلين، وترانزيستور بخمسة شكل.";
    const draft = purchaseDraft(raw, text, "ILS", "2026-12-02", []);
    expect(draft.lines.map((line: { unitPrice: string | null }) => line.unitPrice)).toEqual(["60.00", "50.00", "60.00", "1.00", "2.00", "5.00"]);
    expect(draft.total).toBe("178.00");
    expect(draft.questions).toEqual([]);
  });
});
