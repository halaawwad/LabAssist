import { act, renderHook } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import { usePurchaseAssistant } from "../../../../shared/project-work/usePurchaseAssistant";
import type { FinanceClient } from "../../../../shared/project-work/useProjectFinance";
import { ApiError } from "../../../../shared/auth/session-client";
const draft = { label: "Resistor", quantity: 2, unitPrice: "7.50", questions: [], canApply: true };
const fake = (request: unknown) =>
  ({ assistantRequest: request, save: vi.fn() }) as unknown as FinanceClient;
it("analysis only previews and never saves an expense", async () => {
  const finance = fake(vi.fn().mockResolvedValue(draft));
  const { result } = renderHook(() => usePurchaseAssistant(finance));
  act(() => result.current.setText("قطعتين ب15"));
  await act(async () => {
    await result.current.analyse();
  });
  expect(result.current.draft).toEqual(draft);
  expect(finance.save).not.toHaveBeenCalled();
});
it("transcription remains editable and does not analyse or save automatically", async () => {
  const request = vi.fn().mockResolvedValue({ transcript: "قطعتين ب15" }),
    finance = fake(request);
  const { result } = renderHook(() => usePurchaseAssistant(finance));
  await act(async () => {
    await result.current.transcribe("audio", "webm");
  });
  expect(result.current.text).toBe("قطعتين ب15");
  expect(result.current.draft).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
  expect(finance.save).not.toHaveBeenCalled();
});
it("ignores a stale analysis after the input changes", async () => {
  let resolve!: (value: unknown) => void;
  const finance = fake(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  const { result } = renderHook(() => usePurchaseAssistant(finance));
  let pending!: Promise<void>;
  act(() => {
    pending = result.current.analyse();
  });
  act(() => result.current.setText("changed"));
  await act(async () => {
    resolve(draft);
    await pending;
  });
  expect(result.current.draft).toBeNull();
});
it("preserves input and shows the manual fallback when free limits are reached", async () => {
  const finance = fake(vi.fn().mockRejectedValue(new ApiError(429)));
  const { result } = renderHook(() => usePurchaseAssistant(finance));
  act(() => result.current.setText("two parts"));
  await act(async () => {
    await result.current.analyse();
  });
  expect(result.current.text).toBe("two parts");
  expect(result.current.error).toContain("quota");
  expect(finance.save).not.toHaveBeenCalled();
});

it("shows one useful correction prompt instead of an empty purchase review", async () => {
  const finance = fake(
    vi
      .fn()
      .mockResolvedValue({ ...draft, label: "", quantity: null, unitPrice: null, canApply: false }),
  );
  const { result } = renderHook(() => usePurchaseAssistant(finance));
  act(() => result.current.setText("راز باري باي بشري شاكت"));
  await act(async () => {
    await result.current.analyse();
  });
  expect(result.current.draft).toBeNull();
  expect(result.current.error).toContain("Purchase is unclear");
  expect(finance.save).not.toHaveBeenCalled();
});
