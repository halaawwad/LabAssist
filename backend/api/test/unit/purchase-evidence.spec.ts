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
});
