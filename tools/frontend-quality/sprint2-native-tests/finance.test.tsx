import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LiveFinancePanel, LiveBudgetSummary } from "../../../mobile/src/native/ProjectFinance";
vi.mock("../../../mobile/src/native/BomPlanningControls", () => ({ BomPlanningControls: () => null }));
vi.mock("@/components/Controls", () => ({ IconButton: ({ label, onPress }: { label: string; onPress: () => void }) => <button aria-label={label} onClick={onPress} /> }));
const state = vi.hoisted(() => ({ finance: null as any, push: vi.fn() }));
vi.mock("../../../mobile/src/native/StudentReference", () => ({
  useProjectWorkspace: () => ({ finance: state.finance }),
}));
vi.mock("../../../mobile/src/native/router", () => ({ router: { push: state.push } }));
vi.mock("../../../mobile/src/native/PurchaseAssistant", () => ({
  PurchaseAssistant: ({ onApply }: any) => (
    <button
      onClick={() =>
        onApply({
          bomItemId: "p",
          label: "Reviewed resistor",
          quantity: 2,
          unitPrice: "3",
          sellerName: "Shop",
          purchasedOn: "2026-11-30",
        })
      }
    >
      Apply draft
    </button>
  ),
}));
vi.mock("@/components", () => ({
  AppText: ({ children, accessibilityRole }: any) => (
    <span role={accessibilityRole}>{children}</span>
  ),
  Button: ({ title, onPress, disabled, loading }: any) => (
    <button disabled={disabled || loading} onClick={onPress}>
      {title}
    </button>
  ),
}));
vi.mock("@/components/MobileKit", () => ({
  kit: {},
  useCopy: () => (en: string) => en,
  Panel: ({ children, title }: any) => (
    <section>
      {title}
      {children}
    </section>
  ),
  Ring: ({ value }: any) => <span aria-label="Percentage">{value}</span>,
  Field: ({ label, value, onChangeText, editable }: any) => (
    <input
      aria-label={label}
      value={value}
      disabled={editable === false}
      onChange={(e) => onChangeText(e.target.value)}
    />
  ),
  SegmentedControl: ({ options, value, onChange, accessibilityLabel }: any) => (
    <select
      aria-label={accessibilityLabel}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {options.map((o: any) => (
        <option key={o.id} value={o.id}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}));
const part = {
  id: "p",
  name: "Resistor",
  quantityRequired: 2,
  acquiredQuantity: 1,
  missingQuantity: 1,
  estimatedUnitPrice: "4",
  isNeeded: true,
  notNeededReason: "",
  notes: "",
  revision: 1,
};
beforeEach(() => {
  state.finance = {
    data: {
      projectId: "project",
      readOnly: false,
      budget: {
        amount: "100",
        currency: "ILS",
        spent: "7",
        remaining: "93",
        revision: 1,
        estimatedKnown: "8",
        unpricedItems: 1,
      },
      bom: [
        part,
        {
          ...part,
          id: "old",
          name: "Old part",
          isNeeded: false,
          estimatedUnitPrice: null,
          notNeededReason: "Replaced",
        },
      ],
      expenses: [
        {
          id: "e",
          status: "POSTED",
          amount: "7",
          revision: 1,
          purchasedOn: "2026-11-29",
          lines: [{ label: "Purchase" }],
        },
        {
          id: "old",
          status: "VOIDED",
          amount: "3",
          purchasedOn: "2026-11-28",
          voidReason: "Returned",
          lines: [{ label: "Old purchase" }],
        },
      ],
    },
    loading: false,
    error: null,
    saving: false,
    save: vi.fn().mockResolvedValue(true),
    reload: vi.fn().mockResolvedValue(null),
  };
});
afterEach(cleanup);
const fill = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
it.each([true, false])("missing finance offers retry (loading=%s)", (loading) => {
  state.finance.data = null;
  state.finance.loading = loading;
  render(<LiveFinancePanel />);
  expect(screen.getByRole("alert").textContent).toContain(loading ? "Loading" : "Could not load");
  fireEvent.click(screen.getByText("Retry"));
  expect(state.finance.reload).toHaveBeenCalled();
});
it.each(["loading", "error", "empty"])("summary explains %s", (kind) => {
  state.finance.data = null;
  state.finance.loading = kind === "loading";
  state.finance.error = kind === "error" ? "load" : null;
  const manage = vi.fn();
  render(<LiveBudgetSummary onManage={manage} />);
  fireEvent.click(screen.getByText("Manage budget & parts"));
  expect(manage).toHaveBeenCalled();
});
it("native finance saves budget, creates and edits parts, purchases and voids with history", async () => {
  render(<LiveFinancePanel />);
  fill("Budget amount", "200");
  fireEvent.click(screen.getByText("Save budget"));
  await screen.findByText("Budget saved.");
  fill("Part name", "Sensor");
  fill("Required quantity", "3");
  fill("Estimated unit price (optional)", "5");
  fill("Notes", "Needed");
  fireEvent.click(screen.getByText("Save part"));
  await screen.findByText("Part saved.");
  fireEvent.click(screen.getAllByRole("button", { name: "Edit part" })[0]);
  fill("Part needed", "no");
  fill("Reason", "Changed design");
  fireEvent.click(screen.getByText("Save part"));
  await waitFor(() =>
    expect(state.finance.save).toHaveBeenCalledWith(
      "bom/p",
      "PATCH",
      expect.objectContaining({ isNeeded: false }),
    ),
  );
  fireEvent.click(screen.getAllByRole("button", { name: "Edit part" })[0]);
  fill("Part needed", "yes");
  fireEvent.click(screen.getByText("Cancel edit"));
  fireEvent.click(screen.getByText("Apply draft"));
  expect(screen.getByLabelText("Purchase description")).toHaveValue("Reviewed resistor");
  fireEvent.click(screen.getByText("Save purchase"));
  await screen.findByText("Purchase recorded.");
  expect(state.finance.save).toHaveBeenCalledWith(
    "expenses",
    "POST",
    expect.objectContaining({ sellerName: "Shop" }),
  );
  fireEvent.click(screen.getByText("Clear purchase form"));
  fireEvent.click(screen.getByText("Void expense"));
  fireEvent.click(screen.getByText("Keep expense"));
  fireEvent.click(screen.getByText("Void expense"));
  expect(screen.getByText("Confirm cancellation")).toBeDisabled();
  fill("Cancellation reason", "Returned");
  fireEvent.click(screen.getByText("Confirm cancellation"));
  await screen.findByText("Expense voided; history preserved.");
  expect(screen.getByText("Old purchase")).toBeTruthy();
  fireEvent.click(screen.getByText("Explore component catalog"));
  expect(state.push).toHaveBeenCalledWith("/native/student/catalog");
});
it.each(["conflict", "save"])("save failure %s supports reload", (error) => {
  state.finance.error = error;
  render(<LiveFinancePanel />);
  expect(screen.getByRole("alert")).toBeTruthy();
  fireEvent.click(screen.getByText("Reload finances"));
  expect(state.finance.reload).toHaveBeenCalled();
});
it("empty finance permits first budget currency selection", async () => {
  state.finance.data.budget = null;
  state.finance.data.bom = [];
  state.finance.data.expenses = [];
  render(<LiveFinancePanel />);
  expect(screen.getByText("No parts added yet.")).toBeTruthy();
  expect(screen.getByText("No purchases recorded.")).toBeTruthy();
  fill("Currency", "USD");
  fill("Budget amount", "0");
  fireEvent.click(screen.getByText("Save budget"));
  await waitFor(() =>
    expect(state.finance.save).toHaveBeenCalledWith(
      "budget",
      "PUT",
      expect.objectContaining({ currency: "USD" }),
    ),
  );
});
it.each(["0", "7"])("zero budget summary handles spent %s and read-only controls", (spent) => {
  state.finance.data.readOnly = true;
  state.finance.data.budget.amount = "0";
  state.finance.data.budget.spent = spent;
  render(<LiveFinancePanel />);
  expect(screen.getByText("This project is read-only.")).toBeTruthy();
  expect(screen.getByText("Save budget")).toBeDisabled();
  expect(screen.getByText("Save part")).toBeDisabled();
  expect(screen.getByText("Save purchase")).toBeDisabled();
});
