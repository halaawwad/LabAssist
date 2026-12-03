import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useFinanceEditor } from "../../../shared/project-work/useFinanceEditor";
import { usePurchaseAssistant } from "../../../shared/project-work/usePurchaseAssistant";
import { ApiError } from "../../../shared/auth/session-client";
afterEach(cleanup);
const part = {
  id: "part",
  name: "Resistor",
  revision: 2,
  quantityRequired: 2,
  estimatedUnitPrice: "4.00",
  notes: "note",
  isNeeded: true,
  notNeededReason: "",
};
const data = {
  projectId: "project",
  readOnly: false,
  budget: { amount: "100.00", currency: "ILS", revision: 2 },
  bom: [part],
  expenses: [],
};
function finance() {
  return {
    data,
    error: null,
    loading: false,
    saving: false,
    reload: vi.fn().mockResolvedValue(data),
    save: vi.fn().mockResolvedValue(true),
    assistantRequest: vi.fn(),
  };
}
it("finance editor handles configured and initial budgets, latest revisions and failed saves", async () => {
  const f = finance();
  const { result } = renderHook(() => useFinanceEditor(f as never));
  await act(async () => result.current.saveBudget());
  expect(f.save).toHaveBeenCalledWith(
    "budget",
    "PUT",
    expect.objectContaining({ expectedRevision: 2 }),
  );
  expect(result.current.budget.expectedRevision).toBe(3);
  expect(result.current.notice).toBe("budgetSaved");
  await act(async () => result.current.latestBudget());
  expect(result.current.budget.expectedRevision).toBe(2);
  f.reload.mockResolvedValueOnce(null as never);
  await act(async () => result.current.latestBudget());
  expect(result.current.budget.expectedRevision).toBe(2);
  f.reload.mockResolvedValueOnce({ ...data, budget: null } as never);
  await act(async () => result.current.latestBudget());
  expect(result.current.budget.expectedRevision).toBeNull();
  await act(async () => result.current.saveBudget());
  expect(result.current.budget.expectedRevision).toBe(0);
  f.save.mockResolvedValueOnce(false);
  await act(async () => result.current.saveBudget());
  expect(result.current.notice).toBe("");
});
it("finance editor preserves BOM changes on failure and sends revision on edits", async () => {
  const f = finance();
  const { result } = renderHook(() => useFinanceEditor(f as never));
  act(() => result.current.editBom(part as never));
  expect(result.current.bom.expectedRevision).toBe(2);
  f.save.mockResolvedValueOnce(false);
  await act(async () => result.current.saveBom());
  expect(result.current.bom.id).toBe("part");
  await act(async () => result.current.saveBom());
  expect(f.save).toHaveBeenCalledWith(
    "bom/part",
    "PATCH",
    expect.objectContaining({ expectedRevision: 2, isNeeded: true }),
  );
  expect(result.current.bom.id).toBe("");
  expect(result.current.notice).toBe("bomSaved");
  act(() => result.current.editBom({ ...part, estimatedUnitPrice: null } as never));
  expect(result.current.bom.estimatedUnitPrice).toBe("");
  act(() => result.current.cancelBom());
  expect(result.current.bom.name).toBe("");
});
it("finance editor chooses known versus custom purchases and reconciles voids", async () => {
  const f = finance();
  const { result } = renderHook(() => useFinanceEditor(f as never));
  act(() => result.current.choosePart("part"));
  expect(result.current.expense.label).toBe("Resistor");
  expect(result.current.expense.unitPrice).toBe("4.00");
  act(() => result.current.choosePart("missing"));
  expect(result.current.expense.label).toBe("");
  act(() => result.current.startNewExpense());
  expect(result.current.notice).toBe("");
  await act(async () => result.current.saveVoid());
  expect(f.save).not.toHaveBeenCalled();
  act(() => result.current.prepareVoid({ id: "expense", revision: 3 } as never));
  await act(async () => result.current.saveVoid());
  expect(f.save).not.toHaveBeenCalled();
  act(() =>
    result.current.setVoidDraft({ id: "expense", expectedRevision: 3, reason: " Returned " }),
  );
  f.save.mockResolvedValueOnce(false);
  await act(async () => result.current.saveVoid());
  expect(result.current.voidDraft).toBeTruthy();
  await act(async () => result.current.saveVoid());
  expect(f.save).toHaveBeenCalledWith("expenses/expense/void", "POST", {
    expectedRevision: 3,
    reason: "Returned",
  });
  expect(result.current.notice).toBe("expenseVoided");
  expect(result.current.voidDraft).toBeNull();
});
it.each(["0", "-1", "1.5", "1000001", "invalid"])(
  "finance editor blocks invalid quantity %s",
  (quantity) => {
    const f = finance();
    const { result } = renderHook(() => useFinanceEditor(f as never));
    act(() => {
      result.current.setBom({ ...result.current.bom, name: "Sensor", quantityRequired: quantity });
      result.current.setExpense({
        ...result.current.expense,
        label: "Sensor",
        quantity,
        unitPrice: "2",
      });
    });
    expect(result.current.canBom).toBe(false);
    expect(result.current.canExpense).toBe(false);
  },
);
it("finance editor blocks missing budget/read-only and validates money/date", () => {
  const f = finance();
  f.data = { ...data, readOnly: true };
  const readonly = renderHook(() => useFinanceEditor(f as never));
  expect(readonly.result.current.disabled).toBe(true);
  readonly.unmount();
  f.data = { ...data, budget: null } as never;
  const { result } = renderHook(() => useFinanceEditor(f as never));
  expect(result.current.budget.currency).toBe("ILS");
  act(() => {
    result.current.setBudget({ ...result.current.budget, amount: "-1" });
    result.current.setExpense({
      ...result.current.expense,
      label: "Sensor",
      unitPrice: "2",
      purchasedOn: "invalid",
    });
  });
  expect(result.current.canBudget).toBe(false);
  expect(result.current.canExpense).toBe(false);
});
it.each([429, 503, 500])(
  "assistant preview provides distinct safe feedback (%s)",
  async (status) => {
    const f = finance();
    f.assistantRequest.mockRejectedValue(new ApiError(status));
    const { result } = renderHook(() => usePurchaseAssistant(f as never));
    act(() => result.current.setText("two resistors 15 ILS"));
    await act(async () => result.current.analyse());
    expect(result.current.error).toContain(
      status === 429 ? "quota" : status === 503 ? "temporarily" : "Could not analyse",
    );
    expect(result.current.busy).toBe(false);
  },
);
it.each([400, 429, 503])(
  "assistant transcription failure retains safe retry guidance (%s)",
  async (status) => {
    const f = finance();
    f.assistantRequest.mockRejectedValue(new ApiError(status));
    const { result } = renderHook(() => usePurchaseAssistant(f as never));
    await act(async () => result.current.transcribe("audio", "wav", "en"));
    expect(result.current.error).toContain(status === 429 ? "quota" : status === 503 ? "temporarily unavailable" : "record");
    expect(result.current.draft).toBeNull();
  },
);
it("assistant serializes analysis and can clear a reviewed draft", async () => {
  const f = finance();
  let finish!: (value: any) => void;
  f.assistantRequest.mockImplementation(
    () =>
      new Promise((r) => {
        finish = r;
      }),
  );
  const { result } = renderHook(() => usePurchaseAssistant(f as never));
  act(() => result.current.setText("text"));
  let pending!: Promise<void>;
  act(() => {
    pending = result.current.analyse();
  });
  await act(async () => {
    await result.current.analyse();
  });
  expect(f.assistantRequest).toHaveBeenCalledTimes(1);
  await act(async () => {
    finish({ label: "Sensor", quantity: 1, unitPrice: "2", lines: [] });
    await pending;
  });
  expect(result.current.draft).toBeTruthy();
  act(() => result.current.clearDraft());
  expect(result.current.draft).toBeNull();
});
