import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { usePurchaseAssistant } from "../../../shared/project-work/usePurchaseAssistant";
afterEach(cleanup);
it("an obsolete failed analysis cannot overwrite newly edited purchase text", async () => {
  let reject!: (error: Error) => void;
  const finance = {
    assistantRequest: vi.fn(
      () =>
        new Promise((_resolve, fail) => {
          reject = fail;
        }),
    ),
  };
  const { result } = renderHook(() => usePurchaseAssistant(finance as never));
  act(() => result.current.setText("Old purchase"));
  let pending!: Promise<void>;
  act(() => {
    pending = result.current.analyse();
  });
  act(() => result.current.setText("New purchase"));
  await act(async () => {
    reject(new Error("offline"));
    await pending;
  });
  expect(result.current.text).toBe("New purchase");
  expect(result.current.error).toBe("");
  expect(result.current.busy).toBe(false);
});
it.each([429, 503, 400])(
  "current analysis failure %s is visible and clears busy",
  async (status) => {
    const { ApiError } = await import("../../../shared/auth/session-client");
    const finance = { assistantRequest: vi.fn().mockRejectedValue(new ApiError(status)) };
    const { result } = renderHook(() => usePurchaseAssistant(finance as never));
    await act(async () => {
      await result.current.analyse();
    });
    expect(result.current.error).toContain(
      status === 429 ? "rate/quota" : status === 503 ? "temporarily" : "Could not analyse",
    );
    expect(result.current.busy).toBe(false);
  },
);
it.each([
  { label: "", quantity: 1, unitPrice: "3" },
  { label: "Unknown", quantity: null, unitPrice: null },
])("unclear extraction cannot be saved (%j)", async (draft) => {
  const finance = { assistantRequest: vi.fn().mockResolvedValue(draft) };
  const { result } = renderHook(() => usePurchaseAssistant(finance as never));
  await act(async () => {
    await result.current.analyse();
  });
  expect(result.current.draft).toBeNull();
  expect(result.current.error).toContain("Purchase is unclear");
});
it("valid extracted purchase can be reviewed and cleared without saving", async () => {
  const draft = { label: "Resistor", quantity: 1, unitPrice: "3" };
  const finance = { assistantRequest: vi.fn().mockResolvedValue(draft) };
  const { result } = renderHook(() => usePurchaseAssistant(finance as never));
  await act(async () => {
    await result.current.analyse();
  });
  expect(result.current.draft).toEqual(draft);
  act(() => result.current.clearDraft());
  expect(result.current.draft).toBeNull();
});
it("repeated analyse clicks share one outstanding request", async () => {
  let finish!: (v: any) => void;
  const finance = {
    assistantRequest: vi.fn(
      () =>
        new Promise((r) => {
          finish = r;
        }),
    ),
  };
  const { result } = renderHook(() => usePurchaseAssistant(finance as never));
  let pending!: Promise<void>;
  act(() => {
    pending = result.current.analyse();
  });
  await act(async () => {
    await result.current.analyse();
    finish({ label: "Resistor", quantity: 1, unitPrice: "3" });
    await pending;
  });
  expect(finance.assistantRequest).toHaveBeenCalledTimes(1);
});
it("unintelligible audio offers a transcription-specific retry message", async () => {
  const { ApiError } = await import("../../../shared/auth/session-client");
  const finance = { assistantRequest: vi.fn().mockRejectedValue(new ApiError(400)) };
  const { result } = renderHook(() => usePurchaseAssistant(finance as never));
  await act(async () => {
    await result.current.transcribe("audio", "webm", "ar");
  });
  expect(result.current.error).toContain("Could not understand the recording");
});

it.each([[503, 'temporarily unavailable'], [502, 'temporarily unavailable'], [0, 'Connection unavailable'], [429, 'rate/quota']])(
  'transcription failure %s reports service/connection errors without blaming speech and permits retry', async (status, message) => {
    const { ApiError } = await import('../../../shared/auth/session-client');
    const finance = { assistantRequest: vi.fn().mockRejectedValueOnce(new ApiError(status)).mockResolvedValue({ transcript: 'اشتريت أردوينو بستين شيكل' }) };
    const { result } = renderHook(() => usePurchaseAssistant(finance as never));
    await act(async () => { await result.current.transcribe('audio', 'webm', 'ar'); });
    expect(result.current.error).toContain(message);
    expect(result.current.error).not.toContain('Could not understand');
    expect(result.current.busy).toBe(false);
    await act(async () => { await result.current.transcribe('audio', 'webm', 'ar'); });
    expect(result.current.text).toBe('اشتريت أردوينو بستين شيكل');
    expect(result.current.error).toBe('');
    expect(result.current.busy).toBe(false);
  },
);
