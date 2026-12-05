import type { PurchaseDraft } from "../../../../shared/contracts/purchase-assistant";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { useFinanceEditor } from "../../../../shared/project-work/useFinanceEditor";
import {
  useProjectFinance,
  type FinanceClient,
} from "../../../../shared/project-work/useProjectFinance";
import type { SessionClient } from "../../../../shared/auth/session-client";
import type { ProjectFinance } from "../../../../shared/contracts/project-finance";
const data: ProjectFinance = {
  projectId: "p",
  readOnly: false,
  budget: {
    currency: "ILS",
    amount: "100.00",
    spent: "0.00",
    remaining: "100.00",
    estimatedKnown: "0.00",
    unpricedItems: 0,
    revision: 2,
  },
  bom: [],
  expenses: [],
};
const fake = (save = vi.fn(async () => true)): FinanceClient => ({
  data,
  error: null,
  loading: false,
  saving: false,
  reload: vi.fn(async () => data),
  assistantRequest: vi.fn(),
  save,
});
describe("shared project finance drafts", () => {
  it("reloads a teammate's saved budget on the other client", async () => {
    vi.useFakeTimers();
    let server = structuredClone(data);
    const client = {
      authorizedRequest: vi.fn(
        async (_path: string, method?: string, body?: { amount: string }) => {
          if (method === "PUT" && body)
            server = { ...server, budget: { ...server.budget!, amount: body.amount, revision: 3 } };
          return structuredClone(server);
        },
      ),
    } as unknown as SessionClient;
    const first = renderHook(() => useProjectFinance(client, "first", "p"));
    const second = renderHook(() => useProjectFinance(client, "second", "p"));
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      await first.result.current.save("budget", "PUT", {
        amount: "175.00",
        currency: "ILS",
        expectedRevision: 2,
      });
    });
    expect(second.result.current.data?.budget?.amount).toBe("100.00");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15000);
    });
    expect(second.result.current.data?.budget?.amount).toBe("175.00");
    first.unmount();
    second.unmount();
    vi.useRealTimers();
  });
  it("periodically reloads the shared project finance for teammate changes", async () => {
    vi.useFakeTimers();
    const client = { authorizedRequest: vi.fn(async () => data) } as unknown as SessionClient;
    const view = renderHook(() => useProjectFinance(client, "student", "project"));
    await act(async () => {
      await Promise.resolve();
    });
    expect(client.authorizedRequest).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15000);
    });
    expect(client.authorizedRequest).toHaveBeenCalledTimes(2);
    view.unmount();
    vi.useRealTimers();
  });
  it("updates quantity with the current revision and preserves the other item fields", async () => {
    const save = vi.fn(async () => true);
    const { result } = renderHook(() => useFinanceEditor(fake(save)));
    const part = {
      id: "part",
      revision: 3,
      name: "Sensor",
      quantityRequired: 2,
      estimatedUnitPrice: "1.25",
      notes: "keep",
      isNeeded: true,
      notNeededReason: "",
      acquiredQuantity: 1,
      missingQuantity: 1,
      supplyStatus: "PARTIAL" as const,
    };
    await act(async () => {
      await result.current.changeQuantity(part, 3);
    });
    expect(save).toHaveBeenCalledWith("bom/part", "PATCH", {
      name: "Sensor",
      quantityRequired: 3,
      estimatedUnitPrice: "1.25",
      notes: "keep",
      expectedRevision: 3,
      isNeeded: true,
      notNeededReason: "",
    });
    await act(async () => {
      await result.current.changeQuantity(part, 0);
    });
    expect(save).toHaveBeenCalledTimes(1);
    await act(async () => {
      await result.current.removeBom(part);
    });
    expect(save).toHaveBeenLastCalledWith("bom/part/suggestion", "PATCH", {
      expectedRevision: 3,
      remove: true,
    });
  });
  it("preserves an uncertain purchase and reuses its idempotency key on retry", async () => {
    const save = vi.fn(async () => false),
      finance = fake(save);
    const { result } = renderHook(() => useFinanceEditor(finance));
    act(() =>
      result.current.setExpense({
        ...result.current.expense,
        label: "Sensor",
        quantity: "2",
        unitPrice: "9.50",
      }),
    );
    await act(async () => {
      await result.current.saveExpense();
    });
    await act(async () => {
      await result.current.saveExpense();
    });
    const first = save.mock.calls[0] as unknown as [string, string, { requestKey: string }];
    const second = save.mock.calls[1] as unknown as [string, string, { requestKey: string }];
    expect(first[2].requestKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(second[2].requestKey).toBe(first[2].requestKey);
    expect(result.current.expense.label).toBe("Sensor");
    expect(result.current.notice).toBe("");
  });
  it("clears a confirmed purchase and gives the next purchase a new key", async () => {
    const save = vi.fn(async () => true);
    const { result } = renderHook(() => useFinanceEditor(fake(save)));
    act(() =>
      result.current.setExpense({ ...result.current.expense, label: "Sensor", unitPrice: "1.00" }),
    );
    await act(async () => {
      await result.current.saveExpense();
    });
    expect(result.current.expense.label).toBe("");
    act(() =>
      result.current.setExpense({ ...result.current.expense, label: "Second", unitPrice: "1.00" }),
    );
    await act(async () => {
      await result.current.saveExpense();
    });
    const calls = save.mock.calls as unknown as [string, string, { requestKey: string }][];
    expect(calls[1]![2].requestKey).not.toBe(calls[0]![2].requestKey);
  });
  it("keeps unknown estimates null and zero estimates as a real price", async () => {
    const save = vi.fn(async () => true);
    const { result } = renderHook(() => useFinanceEditor(fake(save)));
    act(() =>
      result.current.setBom({ ...result.current.bom, name: "Enclosure", estimatedUnitPrice: "" }),
    );
    await act(async () => {
      await result.current.saveBom();
    });
    act(() =>
      result.current.setBom({
        ...result.current.bom,
        name: "Reused part",
        estimatedUnitPrice: "0.00",
      }),
    );
    await act(async () => {
      await result.current.saveBom();
    });
    const calls = save.mock.calls as unknown as [
      string,
      string,
      { estimatedUnitPrice: string | null },
    ][];
    expect(calls[0]![2].estimatedUnitPrice).toBeNull();
    expect(calls[1]![2].estimatedUnitPrice).toBe("0.00");
  });
  it("captures budget revision and explicitly reloads the latest budget before retrying", async () => {
    const finance = fake(vi.fn(async () => false));
    finance.reload = vi.fn(async () => ({
      ...data,
      budget: { ...data.budget!, amount: "200.00", revision: 4 },
    }));
    const { result } = renderHook(() => useFinanceEditor(finance));
    await act(async () => {
      await result.current.saveBudget();
    });
    expect(result.current.budget.expectedRevision).toBe(2);
    await act(async () => {
      await result.current.latestBudget();
    });
    expect(result.current.budget).toMatchObject({ amount: "200.00", expectedRevision: 4 });
  });
  it("does not expose a previous project when an older request completes late", async () => {
    let finish: (value: ProjectFinance) => void = () => {};
    const client = {
      authorizedRequest: vi.fn((path: string) =>
        path.includes("/first/")
          ? new Promise<ProjectFinance>((r) => {
              finish = r;
            })
          : Promise.resolve({ ...data, projectId: "second" }),
      ),
    } as unknown as SessionClient;
    const { result, rerender } = renderHook(
      ({ projectId }) => useProjectFinance(client, "student", projectId),
      { initialProps: { projectId: "first" } },
    );
    rerender({ projectId: "second" });
    await waitFor(() => expect(result.current.data?.projectId).toBe("second"));
    await act(async () => {
      finish({ ...data, projectId: "first" });
    });
    expect(result.current.data?.projectId).toBe("second");
  });
});

it("saves all reviewed lines directly, reuses its key on an uncertain retry and prevents a second confirmed save", async () => {
  const save = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true),
    finance = fake(save);
  const { result } = renderHook(() => useFinanceEditor(finance));
  const draft = {
    canApply: true,
    label: "A,B",
    quantity: null,
    unitPrice: null,
    currency: "ILS",
    sellerName: "Shop",
    purchasedOn: "2026-11-28",
    lines: [
      { label: "A", quantity: 1, unitPrice: "70.00", currency: "ILS", bomItemId: "" },
      { label: "B", quantity: 1, unitPrice: "60.00", currency: "ILS", bomItemId: "" },
    ],
  } as PurchaseDraft;
  await act(async () => {
    expect(await result.current.saveReviewedPurchase(draft)).toBe(false);
  });
  await act(async () => {
    expect(await result.current.saveReviewedPurchase(draft)).toBe(true);
  });
  await act(async () => {
    expect(await result.current.saveReviewedPurchase(draft)).toBe(true);
  });
  expect(save).toHaveBeenCalledTimes(2);
  const first = save.mock.calls[0] as [string, string, { requestKey: string; lines: unknown[] }],
    second = save.mock.calls[1] as typeof first;
  expect(first[2].lines).toHaveLength(2);
  expect(first[2].requestKey).toBe(second[2].requestKey);
});
it("does not directly save a review with incomplete line details", async () => {
  const save = vi.fn(),
    finance = fake(save);
  const { result } = renderHook(() => useFinanceEditor(finance));
  await act(async () => {
    expect(
      await result.current.saveReviewedPurchase({
        canApply: true,
        label: "A",
        quantity: null,
        unitPrice: "2.00",
        currency: "ILS",
      } as PurchaseDraft),
    ).toBe(false);
  });
  expect(save).not.toHaveBeenCalled();
});
