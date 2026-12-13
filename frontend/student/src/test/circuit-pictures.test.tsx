import { renderHook, waitFor, act, cleanup } from "@testing-library/react";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
const engine = vi.hoisted(() => ({ created: 0, captured: 0, disposed: 0 }));
vi.mock("../lib/lab/engine", () => ({
  LabEngine: class {
    constructor() {
      engine.created++;
    }
    setGrid() {}
    setData() {}
    resetView() {}
    captureThumbnail() {
      return `data:image/webp;base64,${++engine.captured}`;
    }
    dispose() {
      engine.disposed++;
    }
  },
}));
import { useCircuitPictures } from "../lib/lab/useCircuitPictures";
let notify: (entries: unknown[]) => void;
const targets: HTMLElement[] = [];
beforeEach(() => {
  engine.created = engine.captured = engine.disposed = 0;
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: (entries: unknown[]) => void) {
        notify = callback;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("requestIdleCallback", (cb: () => void) => setTimeout(cb, 0));
  for (const id of ["visible", "hidden"]) {
    const el = document.createElement("a");
    el.dataset["circuitPicture"] = id;
    document.body.append(el);
    targets.push(el);
  }
});
afterEach(() => {
  cleanup();
  targets.splice(0).forEach((el) => el.remove());
  vi.unstubAllGlobals();
});
const graph = (id: string) => ({
  parts: [{ id, type: "arduino-uno", x: 0, z: 0, rot: 0 as const }],
  wires: [],
});
it("renders only observed cards, reuses cached snapshots after reopening, and invalidates edited graphs", async () => {
  const entries = [
    { id: "visible", data: graph("cache-proof") },
    { id: "hidden", data: graph("not-visible") },
  ];
  const first = renderHook(() => useCircuitPictures(entries));
  expect(engine.created).toBe(0);
  act(() => notify([{ target: targets[0], isIntersecting: true }]));
  await waitFor(() => expect(first.result.current["visible"]).toBeTruthy());
  expect(engine.captured).toBe(1);
  expect(first.result.current["hidden"]).toBeUndefined();
  first.unmount();
  const second = renderHook(({ rows }) => useCircuitPictures(rows), {
    initialProps: { rows: entries },
  });
  act(() => notify([{ target: targets[0], isIntersecting: true }]));
  await waitFor(() => expect(second.result.current["visible"]).toBeTruthy());
  expect(engine.captured).toBe(1);
  second.rerender({ rows: [{ id: "visible", data: graph("changed-graph") }] });
  act(() => notify([{ target: targets[0], isIntersecting: true }]));
  await waitFor(() => expect(engine.captured).toBe(2));
});
it("cancels queued preview work immediately when leaving the screen", async () => {
  const view = renderHook(() =>
    useCircuitPictures([{ id: "visible", data: graph("cancel-proof") }]),
  );
  act(() => notify([{ target: targets[0], isIntersecting: true }]));
  view.unmount();
  await new Promise((resolve) => setTimeout(resolve, 25));
  expect(engine.created).toBe(0);
  expect(engine.captured).toBe(0);
});
