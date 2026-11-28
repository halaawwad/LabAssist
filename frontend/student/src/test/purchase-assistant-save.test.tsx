import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import type { FinanceClient } from "../../../../shared/project-work/useProjectFinance";
import { PurchaseAssistant } from "../components/PurchaseAssistant";
const draft = {
  canApply: true,
  label: "A,B",
  quantity: null,
  unitPrice: null,
  total: "3.00",
  currency: "ILS",
  sellerName: "",
  purchasedOn: "2026-11-28",
  bomItemId: "",
  questions: ["Repeated warning", "Repeated warning"],
  lines: [
    { label: "A", quantity: 1, unitPrice: "1.00", currency: "ILS", bomItemId: "" },
    { label: "B", quantity: 1, unitPrice: "2.00", currency: "ILS", bomItemId: "" },
  ],
};
vi.mock("../../../../shared/project-work/usePurchaseAssistant", () => ({
  usePurchaseAssistant: () => ({
    draft,
    text: "two parts",
    setText: vi.fn(),
    analyse: vi.fn(),
    transcribe: vi.fn(),
    clearDraft: vi.fn(),
    busy: false,
    error: "",
  }),
}));
it("saves directly without an onSave prop and renders repeated warnings with unique keys", async () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  const save = vi.fn().mockResolvedValue(true);
  const finance = {
    data: { budget: { currency: "ILS" }, readOnly: false },
    save,
    saving: false,
  } as unknown as FinanceClient;
  try {
    render(<PurchaseAssistant finance={finance} onApply={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Save reviewed purchase" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    await screen.findByText("Purchase recorded.");
    fireEvent.click(screen.getByRole("button", { name: "Save reviewed purchase" }));
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]![2].lines).toHaveLength(2);
    expect(errors.mock.calls.some((c) => String(c[0]).includes("same key"))).toBe(false);
  } finally {
    errors.mockRestore();
  }
});
