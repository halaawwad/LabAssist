import { renderHook, act, waitFor, cleanup } from "@testing-library/react";
import { afterEach, it, expect, vi } from "vitest";
import { useLiveElectrical } from "../lib/lab/useLiveElectrical";
import { CATALOG_MAP } from "../lib/lab/catalog";
import type { CircuitModel } from "../../../../shared/circuits/contracts";
const api = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../../../../shared/auth/web-session", () => ({
  webClient: () => ({ authorizedRequest: api.request }),
}));
const models = Object.entries(CATALOG_MAP).map(([id, m]) => ({
  id,
  version: 1,
  definition: m,
  pins: m.pins.map((p, index) => ({ index, name: p.name, kind: p.kind, direction: p.dir })),
})) as unknown as CircuitModel[];
const data = {
  parts: [{ id: "s", type: "power-source", x: 0, z: 0, rot: 0, voltage: 5 }],
  wires: [],
};
afterEach(() => {
  cleanup();
  api.request.mockReset();
});
it("shows an immediate short offline without asking for a manual check or OpenAI", () => {
  api.request.mockRejectedValue(Error("offline"));
  const d = {
    ...data,
    wires: [
      { id: "short", from: { partId: "s", pin: 0 }, to: { partId: "s", pin: 1 }, color: "#111" },
    ],
  };
  const h = renderHook(() => useLiveElectrical(d, models, "mixed"));
  expect(h.result.current.findings.some((f) => f.code === "SHORT")).toBe(true);
  expect(api.request.mock.calls.filter((c) => String(c[0]).endsWith("/hybrid"))).toHaveLength(0);
});
it("debounces checks and aborts the old request when the graph changes", async () => {
  api.request.mockImplementation(() => new Promise(() => {}));
  const h = renderHook(({ d }) => useLiveElectrical(d, models, "mixed"), {
    initialProps: { d: data },
  });
  await waitFor(
    () =>
      expect(api.request.mock.calls.filter((c) => String(c[0]).endsWith("/hybrid"))).toHaveLength(
        1,
      ),
    { timeout: 1800 },
  );
  const call = api.request.mock.calls.find((c) => String(c[0]).endsWith("/hybrid"))!;
  expect(call[2].allowAi).toBe(false);
  const signal = call[3] as AbortSignal;
  expect(signal.aborted).toBe(false);
  act(() => h.rerender({ d: { ...data, parts: [{ ...data.parts[0]!, voltage: 9 }] } }));
  expect(signal.aborted).toBe(true);
});
it("retains a confirmed local 100V scope error even when a server response omits it", async () => {
  api.request.mockImplementation((path: string) =>
    path.endsWith("/knowledge")
      ? Promise.reject(Error("offline"))
      : Promise.resolve({
          mode: "auto",
          retrievals: [],
          review: {
            graphHash: "server-snapshot",
            status: "no_detected_issue",
            findings: [],
            evidence: [],
            ai: { status: "not_requested", focusIds: [] },
            coverage: { parts: 1, wires: 0, unverifiedModels: [] },
          },
        }),
  );
  const d = { ...data, parts: [{ ...data.parts[0]!, voltage: 100 }] };
  const h = renderHook(() => useLiveElectrical(d, models, "mixed"));
  expect(h.result.current.findings.some((f) => f.code === "SCOPE")).toBe(true);
  await waitFor(() => expect(h.result.current.review).toBeDefined(), { timeout: 1800 });
  expect(h.result.current.findings.some((f) => f.code === "SCOPE" && f.severity === "error")).toBe(
    true,
  );
});

it("reuses the local worker across edits and ignores stale graph and language replies", () => {
  const workers: {
    onmessage?: (event: { data: unknown }) => void;
    postMessage: ReturnType<typeof vi.fn>;
    terminate: ReturnType<typeof vi.fn>;
  }[] = [];
  class FakeWorker {
    onmessage?: (event: { data: unknown }) => void;
    onerror?: () => void;
    postMessage = vi.fn();
    terminate = vi.fn();
    constructor() {
      workers.push(this);
    }
  }
  vi.stubGlobal("Worker", FakeWorker);
  api.request.mockImplementation(() => new Promise(() => {}));
  try {
    const h = renderHook(({ d, lang }) => useLiveElectrical(d, models, lang), {
      initialProps: { d: data, lang: "en" as "en" | "ar" },
    });
    const worker = workers[0]!;
    const first = worker.postMessage.mock.calls[0]![0];
    h.rerender({ d: { ...data, parts: [{ ...data.parts[0]!, voltage: 9 }] }, lang: "ar" });
    const latest = worker.postMessage.mock.calls.at(-1)![0];
    const review = {
      graphHash: "local",
      status: "needs_information",
      findings: [],
      evidence: [],
      ai: { status: "not_requested", focusIds: [] },
      coverage: { parts: 1, wires: 0, unverifiedModels: [] },
    };
    act(() => worker.onmessage?.({ data: { ...first, review } }));
    expect(h.result.current.localComplete).toBe(false);
    act(() => worker.onmessage?.({ data: { ...latest, language: "en", review } }));
    expect(h.result.current.localComplete).toBe(false);
    act(() => worker.onmessage?.({ data: { ...latest, review } }));
    expect(h.result.current.localComplete).toBe(true);
    expect(workers).toHaveLength(1);
    h.unmount();
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("preserves explicit component identity selections when the UI variant map is empty", async () => {
  const posted = vi.fn();
  class FakeWorker {
    onmessage?: (event: { data: unknown }) => void;
    onerror?: () => void;
    postMessage = posted;
    terminate = vi.fn();
  }
  vi.stubGlobal("Worker", FakeWorker);
  api.request.mockImplementation(() => new Promise(() => {}));
  try {
    const d = { parts: [{ id: "sensor", type: "dht22", x: 0, z: 0, rot: 0 }], wires: [] };
    const h = renderHook(() =>
      useLiveElectrical(
        d,
        models,
        "en",
        {},
        { virtualProfiles: true, componentVariants: { sensor: "adafruit-guide-dht22" } },
      ),
    );
    expect(posted.mock.calls[0]![0].conditions.componentVariants).toEqual({
      sensor: "adafruit-guide-dht22",
    });
    await waitFor(
      () => expect(api.request.mock.calls.some((c) => String(c[0]).endsWith("/hybrid"))).toBe(true),
      { timeout: 1800 },
    );
    expect(
      api.request.mock.calls.find((c) => String(c[0]).endsWith("/hybrid"))![2].analysisConditions
        .componentVariants,
    ).toEqual({ sensor: "adafruit-guide-dht22" });
    h.unmount();
  } finally {
    vi.unstubAllGlobals();
  }
});
