import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  LiveProjectFinance,
  LiveFinanceSummary,
} from "../../../frontend/student/src/components/ProjectFinance";
const state = vi.hoisted(() => ({ finance: null as any }));
vi.mock("@/lib/projectWorkspace", () => ({
  useProjectWorkspace: () => ({ finance: state.finance }),
}));
vi.mock("@tanstack/react-router", () => ({ Link: ({ children }: any) => <a>{children}</a> }));
vi.mock("@/components/ProjectMetricArt", () => ({ ProjectMetricArt: () => null }));
const part = {
  id: "part",
  name: "Resistor",
  quantityRequired: 2,
  acquiredQuantity: 1,
  missingQuantity: 1,
  estimatedUnitPrice: "4.00",
  isNeeded: true,
  notNeededReason: "",
  notes: "Design",
  revision: 2,
};
function make() {
  return {
    data: {
      projectId: "p",
      readOnly: false,
      budget: {
        amount: "100.00",
        currency: "ILS",
        spent: "7.00",
        remaining: "93.00",
        estimatedKnown: "8.00",
        unpricedItems: 1,
        revision: 2,
      },
      bom: [
        part,
        {
          ...part,
          id: "unused",
          name: "Old part",
          isNeeded: false,
          notNeededReason: "Replaced",
          estimatedUnitPrice: null,
        },
      ],
      expenses: [
        {
          id: "e",
          amount: "7.00",
          purchasedOn: "2026-11-29",
          status: "POSTED",
          revision: 1,
          lines: [{ label: "Purchased resistor" }],
        },
        {
          id: "old",
          amount: "3.00",
          purchasedOn: "2026-11-28",
          status: "VOIDED",
          voidReason: "Returned",
          lines: [{ label: "Old purchase" }],
        },
      ],
    },
    error: null,
    loading: false,
    saving: false,
    save: vi.fn().mockResolvedValue(true),
    reload: vi.fn().mockResolvedValue(null),
    assistantRequest: vi.fn(),
  };
}
beforeEach(() => {
  state.finance = make();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);
const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label, { exact: true }), { target: { value } });
it.each([true, false])("finance missing state offers retry (loading=%s)", (loading) => {
  state.finance.data = null;
  state.finance.loading = loading;
  render(<LiveProjectFinance />);
  expect(screen.getByRole("alert").textContent).toContain(loading ? "Loading" : "Could not load");
  fireEvent.click(screen.getByText("Retry finances"));
  expect(state.finance.reload).toHaveBeenCalled();
});
it.each(["loading", "error", "empty"])("budget summary explains %s state", (kind) => {
  state.finance.data = null;
  state.finance.loading = kind === "loading";
  state.finance.error = kind === "error" ? "load" : null;
  const manage = vi.fn();
  render(<LiveFinanceSummary onManage={manage} />);
  fireEvent.click(screen.getByText("Manage budget & parts"));
  expect(manage).toHaveBeenCalled();
});
it("finance form saves budget, adds/edits/cancels parts, purchases and voids without deleting history", async () => {
  render(<LiveProjectFinance />);
  fill("Budget amount", "200.00");
  fireEvent.click(screen.getByText("Save budget"));
  await screen.findByText("Budget saved.");
  expect(state.finance.save).toHaveBeenCalledWith(
    "budget",
    "PUT",
    expect.objectContaining({ amount: "200.00" }),
  );
  fill("Part name", "New sensor");
  fill("Required quantity", "3");
  fill("Estimated unit price (optional)", "5.50");
  fill("Notes", "New requirement");
  fireEvent.click(screen.getByText("Save part"));
  await screen.findByText("Part saved.");
  expect(state.finance.save).toHaveBeenCalledWith(
    "bom",
    "POST",
    expect.objectContaining({ name: "New sensor", quantityRequired: 3 }),
  );
  fireEvent.click(screen.getAllByText("Edit part")[0]);
  fireEvent.click(screen.getByLabelText("Still needed"));
  fill("Reason", "Design changed");
  fireEvent.click(screen.getByText("Save part"));
  await waitFor(() =>
    expect(state.finance.save).toHaveBeenCalledWith(
      "bom/part",
      "PATCH",
      expect.objectContaining({
        expectedRevision: 2,
        isNeeded: false,
        notNeededReason: "Design changed",
      }),
    ),
  );
  fireEvent.click(screen.getAllByText("Edit part")[0]);
  fireEvent.click(screen.getByText("Cancel edit"));
  expect((screen.getByLabelText("Part name") as HTMLInputElement).value).toBe("");
  fireEvent.change(screen.getByLabelText("Purchased part"), { target: { value: "part" } });
  fill("Purchase description", "Actual resistor");
  fill("Purchase quantity", "2");
  fill("Actual unit price", "3.50");
  fill("Purchase date", "2026-11-29");
  fill("Seller (optional)", "Test shop");
  fireEvent.click(screen.getByText("Save purchase"));
  await screen.findByText("Purchase recorded.");
  expect(state.finance.save).toHaveBeenCalledWith(
    "expenses",
    "POST",
    expect.objectContaining({
      sellerName: "Test shop",
      lines: [{ bomItemId: "part", label: "Actual resistor", quantity: 2, unitPrice: "3.50" }],
    }),
  );
  fireEvent.click(screen.getByText("Clear purchase form"));
  fireEvent.click(screen.getByText("Void expense"));
  fireEvent.click(screen.getByText("Keep expense"));
  expect(screen.queryByLabelText("Cancellation reason")).toBeNull();
  fireEvent.click(screen.getByText("Void expense"));
  expect(screen.getByText("Confirm cancellation")).toBeDisabled();
  fill("Cancellation reason", "Returned");
  fireEvent.click(screen.getByText("Confirm cancellation"));
  await screen.findByText("Expense voided; history preserved.");
  expect(state.finance.save).toHaveBeenCalledWith("expenses/e/void", "POST", {
    expectedRevision: 1,
    reason: "Returned",
  });
  expect(screen.getByText("Old purchase")).toBeTruthy();
});
it.each(["conflict", "save"])(
  "finance error %s preserves controls and reloads latest data",
  (error) => {
    state.finance.error = error;
    render(<LiveProjectFinance />);
    expect(screen.getByRole("alert")).toBeTruthy();
    fireEvent.click(screen.getByText("Reload finances"));
    expect(state.finance.reload).toHaveBeenCalled();
  },
);
it("finance supports an unconfigured budget and empty history", async () => {
  state.finance.data.budget = null;
  state.finance.data.bom = [];
  state.finance.data.expenses = [];
  render(<LiveProjectFinance />);
  expect(screen.getByText("No parts added yet.")).toBeTruthy();
  expect(screen.getByText("No purchases recorded.")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Currency"), { target: { value: "USD" } });
  fill("Budget amount", "0");
  fireEvent.click(screen.getByText("Save budget"));
  await waitFor(() =>
    expect(state.finance.save).toHaveBeenCalledWith(
      "budget",
      "PUT",
      expect.objectContaining({ currency: "USD", amount: "0" }),
    ),
  );
});
it("read-only finance cannot submit saved records", () => {
  state.finance.data.readOnly = true;
  state.finance.data.budget.amount = "0";
  render(<LiveProjectFinance />);
  expect(screen.getByText("This project is read-only.")).toBeTruthy();
  expect(screen.getByText("Save budget")).toBeDisabled();
  expect(screen.getByText("Save part")).toBeDisabled();
  expect(screen.getByText("Save purchase")).toBeDisabled();
});
