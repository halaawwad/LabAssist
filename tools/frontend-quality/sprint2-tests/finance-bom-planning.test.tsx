import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { useFinanceEditor } from "../../../shared/project-work/useFinanceEditor";
import { hasStoredLocalPrice } from "../../../shared/project-work/localPriceAvailability";
import { useProjectFinance } from "../../../shared/project-work/useProjectFinance";
import { ApiError } from "../../../shared/auth/session-client";
import {
  LiveFinanceSummary,
  LiveProjectFinance,
} from "../../../frontend/student/src/components/ProjectFinance";

const state = vi.hoisted(() => ({ finance: null as any }));
vi.mock("@/lib/projectWorkspace", () => ({
  useProjectWorkspace: () => ({ finance: state.finance }),
}));
vi.mock("@tanstack/react-router", () => ({ Link: ({ children }: any) => <a>{children}</a> }));
vi.mock("@/components/ProjectMetricArt", () => ({
  ProjectMetricArt: ({ value }: { value: number }) => <output aria-label="Budget used">{value}</output>,
}));
// The planning controls talk to the market API; here they only expose the callbacks ProjectFinance wires.
vi.mock("../../../frontend/student/src/components/BomPlanningControls", () => ({
  BomPlanningControls: ({ part, disabled, onReplace, onShop }: any) => (
    <div>
      <button disabled={disabled} onClick={() => void onReplace("finance_sensor")}>
        Replace {part.name}
      </button>
      <button disabled={disabled} onClick={() => void onShop("variant-1", "PIC_INDUSTRIAL")}>
        Price {part.name}
      </button>
    </div>
  ),
}));
vi.mock("../../../frontend/student/src/components/PurchaseAssistant", () => ({
  PurchaseAssistant: ({ onApply }: any) => (
    <div>
      <button
        onClick={() =>
          onApply({ bomItemId: "part", label: "Resistor", quantity: null, unitPrice: null, sellerName: "Shop", purchasedOn: "2026-11-30" })
        }
      >
        Apply incomplete draft
      </button>
      <button
        onClick={() =>
          onApply({ bomItemId: "", label: "Wire", quantity: 3, unitPrice: "2.50", sellerName: "", purchasedOn: "2026-11-29" })
        }
      >
        Apply complete draft
      </button>
    </div>
  ),
}));

const part = {
  id: "part",
  name: "Resistor",
  revision: 2,
  quantityRequired: 2,
  ownedQuantity: 0,
  acquiredQuantity: 0,
  missingQuantity: 2,
  estimatedUnitPrice: "4.00",
  notes: "note",
  isNeeded: true,
  notNeededReason: "",
  catalogKey: "resistor",
};
const unpriced = { ...part, id: "enclosure", name: "Enclosure", quantityRequired: 1, estimatedUnitPrice: null, catalogKey: null, revision: 0 };
const budget = { amount: "100.00", currency: "ILS", spent: "0.00", remaining: "100.00", estimatedKnown: "8.00", unpricedItems: 1, revision: 1 };
function make(overrides: any = {}) {
  return {
    data: { projectId: "p", readOnly: false, budget, bom: [part, unpriced], expenses: [], ...overrides },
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
});
afterEach(cleanup);

it("sends catalog replacement, shop selection and removal with the item revision and rejects malformed input locally", async () => {
  const f = make();
  const { result } = renderHook(() => useFinanceEditor(f as never));
  expect(await result.current.replaceBom(part as never, "Not A Key")).toBe(false);
  expect(await result.current.replaceBom(part as never, "")).toBe(false);
  expect(await result.current.selectShop(part as never, "", "TECHNOLAB")).toBe(false);
  expect(f.save).not.toHaveBeenCalled();
  await act(async () => {
    expect(await result.current.replaceBom(part as never, "finance_sensor-2")).toBe(true);
    expect(await result.current.selectShop(part as never, "variant-1", "TECHNOLAB")).toBe(true);
    expect(await result.current.removeBom(part as never)).toBe(true);
  });
  expect(f.save.mock.calls).toEqual([
    ["bom/part/replace", "POST", { expectedRevision: 2, catalogKey: "finance_sensor-2" }],
    ["bom/part/shop", "POST", { expectedRevision: 2, variantId: "variant-1", shop: "TECHNOLAB" }],
    ["bom/part/suggestion", "PATCH", { expectedRevision: 2, remove: true }],
  ]);
  f.save.mockResolvedValueOnce(false);
  expect(await result.current.replaceBom(part as never, "finance_sensor")).toBe(false);
});

it.each([
  ["read-only project", { readOnly: true }, false],
  ["save in progress", {}, true],
])("blocks every BOM mutation during a %s", async (_label, data, saving) => {
  const f = { ...make(data), saving };
  const { result } = renderHook(() => useFinanceEditor(f as never));
  expect(result.current.disabled).toBe(true);
  expect(await result.current.replaceBom(part as never, "finance_sensor")).toBe(false);
  expect(await result.current.selectShop(part as never, "variant-1", "PIC_INDUSTRIAL")).toBe(false);
  expect(await result.current.removeBom(part as never)).toBe(false);
  expect(await result.current.changeQuantity(part as never, 3)).toBe(false);
  expect(f.save).not.toHaveBeenCalled();
});

it("wires BOM quantity, removal, replacement and shop actions to the selected part", async () => {
  render(<LiveProjectFinance tab="bom" />);
  expect(screen.getByLabelText("Decrease Enclosure quantity")).toHaveProperty("disabled", true);
  expect(screen.getByText("Not priced")).toBeTruthy();
  expect(screen.getByText("ILS 8.00")).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Increase Resistor quantity"));
  fireEvent.click(screen.getByLabelText("Decrease Resistor quantity"));
  fireEvent.click(screen.getByLabelText("Remove Enclosure"));
  fireEvent.click(screen.getByText("Replace Resistor"));
  fireEvent.click(screen.getByText("Price Resistor"));
  await waitFor(() => expect(state.finance.save).toHaveBeenCalledTimes(5));
  expect(state.finance.save.mock.calls).toEqual([
    ["bom/part", "PATCH", expect.objectContaining({ quantityRequired: 3, expectedRevision: 2 })],
    ["bom/part", "PATCH", expect.objectContaining({ quantityRequired: 1, expectedRevision: 2 })],
    ["bom/enclosure/suggestion", "PATCH", { expectedRevision: 0, remove: true }],
    ["bom/part/replace", "POST", { expectedRevision: 2, catalogKey: "finance_sensor" }],
    ["bom/part/shop", "POST", { expectedRevision: 2, variantId: "variant-1", shop: "PIC_INDUSTRIAL" }],
  ]);
});

it("disables BOM planning for read-only projects and explains a missing budget", () => {
  state.finance = make({ readOnly: true, budget: null, bom: [part] });
  render(<LiveProjectFinance tab="bom" />);
  for (const label of ["Increase Resistor quantity", "Decrease Resistor quantity", "Remove Resistor"])
    expect(screen.getByLabelText(label)).toHaveProperty("disabled", true);
  expect(screen.getByText("Replace Resistor")).toHaveProperty("disabled", true);
  expect(screen.getByText("Save a budget before adding parts.")).toBeTruthy();
  expect(screen.getByText(/^\s*8\.00$/)).toBeTruthy();
});

it("applies assistant drafts without inventing an unknown quantity or price", () => {
  render(<LiveProjectFinance tab="budget" />);
  const value = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;
  fireEvent.click(screen.getByText("Apply incomplete draft"));
  expect([value("Purchase description"), value("Purchase quantity"), value("Actual unit price"), value("Purchase date")]).toEqual(["Resistor", "", "", "2026-11-30"]);
  expect((screen.getByLabelText("Purchased part") as HTMLSelectElement).value).toBe("part");
  fireEvent.click(screen.getByText("Apply complete draft"));
  expect([value("Purchase description"), value("Purchase quantity"), value("Actual unit price")]).toEqual(["Wire", "3", "2.50"]);
});

it.each([
  ["an unused zero budget", { amount: "0.00", spent: "0.00", remaining: "0.00" }, "ILS 0.00 still available", "0% used", "0"],
  ["an overspent zero budget", { amount: "0.00", spent: "2.00", remaining: "-2.00" }, "Over budget by 2.00 ILS", "Budget exceeded", "100"],
  ["an overspent budget", { amount: "10.00", spent: "12.50", remaining: "-2.50" }, "Over budget by 2.50 ILS", "125.0% used", "100"],
])("summarises %s without hiding overspend", (_label, values, headline, usage, meter) => {
  state.finance = make({ budget: { ...budget, ...values } });
  render(<LiveFinanceSummary />);
  expect(screen.getByText(headline)).toBeTruthy();
  expect(screen.getByText(usage)).toBeTruthy();
  expect(screen.getByLabelText("Budget used").textContent).toBe(meter);
});

it("ignores listed prices that are missing before suppressing a global estimate", async () => {
  const variants = vi.fn().mockResolvedValue({ items: [{ id: "exact", exact: true }], nextCursor: null });
  const shopPrices = vi.fn().mockResolvedValue({ localShops: [{ priceStatus: "PRICE_FOUND", price: null }, { priceStatus: "PRICE_NOT_LISTED", price: "3.00" }] });
  expect(await hasStoredLocalPrice({ variants, shopPrices }, "part")).toBe(false);
  expect(shopPrices).toHaveBeenCalledWith({ variantId: "exact", quantity: 1 });
});

const deferred = <T,>() => {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((ok, fail) => ((resolve = ok), (reject = fail)));
  return { promise, resolve, reject };
};
const financeFor = (projectId: string) => ({ projectId, readOnly: false, budget, bom: [], expenses: [] });

it("pauses background refresh while a finance save is in flight and reloads once it completes", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  try {
    const pending = deferred<unknown>();
    const authorizedRequest = vi.fn((path: string, method?: string) =>
      method ? pending.promise : Promise.resolve(financeFor("p1")),
    );
    const client = { authorizedRequest } as never;
    const { result } = renderHook(() => useProjectFinance(client, "a", "p1"));
    // waitFor polls with setInterval, which is faked here, so flush the initial load directly.
    await act(async () => {});
    expect(result.current.data?.projectId).toBe("p1");
    const reads = () => authorizedRequest.mock.calls.filter(([, method]) => !method).length;
    let saved!: Promise<boolean>;
    act(() => void (saved = result.current.save("budget", "PUT", { amount: "1.00" })));
    act(() => void vi.advanceTimersByTime(15000));
    expect(reads()).toBe(1);
    await act(async () => pending.resolve({}));
    expect(await saved).toBe(true);
    expect(reads()).toBe(2);
    act(() => void vi.advanceTimersByTime(15000));
    expect(reads()).toBe(3);
  } finally {
    vi.useRealTimers();
  }
});

it.each([
  ["succeeds", (d: ReturnType<typeof deferred<unknown>>) => d.resolve({})],
  ["conflicts", (d: ReturnType<typeof deferred<unknown>>) => d.reject(new ApiError(409))],
])("ignores a save that %s after the student switched project", async (_label, settle) => {
  const pending = deferred<unknown>();
  const authorizedRequest = vi.fn((path: string, method?: string) =>
    method ? pending.promise : Promise.resolve(financeFor(path.split("/")[2])),
  );
  const client = { authorizedRequest } as never;
  const { result, rerender } = renderHook(({ id }) => useProjectFinance(client, "a", id), {
    initialProps: { id: "p1" },
  });
  await waitFor(() => expect(result.current.data?.projectId).toBe("p1"));
  let saved!: Promise<boolean>;
  act(() => void (saved = result.current.save("budget", "PUT", { amount: "1.00" })));
  rerender({ id: "p2" });
  await waitFor(() => expect(result.current.data?.projectId).toBe("p2"));
  await act(async () => settle(pending));
  await saved;
  expect(result.current.error).toBeNull();
  expect(result.current.data?.projectId).toBe("p2");
  expect(authorizedRequest.mock.calls.filter(([path]) => path === "/projects/p1/finance")).toHaveLength(1);
});

it("drops a late finance load failure from the previously selected project", async () => {
  const first = deferred<unknown>();
  const authorizedRequest = vi.fn((path: string) =>
    path.includes("/p1/") ? first.promise : Promise.resolve(financeFor("p2")),
  );
  const client = { authorizedRequest } as never;
  const { result, rerender } = renderHook(({ id }) => useProjectFinance(client, "a", id), {
    initialProps: { id: "p1" },
  });
  rerender({ id: "p2" });
  await waitFor(() => expect(result.current.data?.projectId).toBe("p2"));
  await act(async () => first.reject(new ApiError(500)));
  expect(result.current.error).toBeNull();
  expect(result.current.data?.projectId).toBe("p2");
});
