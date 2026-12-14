import { act, renderHook, waitFor } from "@testing-library/react";
import { it, expect, vi } from "vitest";
vi.mock("../../../../shared/auth/web-session", () => ({ apiMode: () => false }));
vi.mock("../lib/lab/useServerProject", () => ({ useServerProject: () => ({}) }));
import { useProject } from "../lib/lab/useProject";
it("persists an explicitly restored local version across reload without losing either saved version", async () => {
  localStorage.clear();
  const first = renderHook(() => useProject());
  act(() => {
    void first.result.current.createCircuit("Isolated restore regression");
  });
  act(() =>
    first.result.current.edit(() => ({
      parts: [{ id: "s", type: "power-source", x: 0, z: 0, rot: 0, voltage: 5 }],
      wires: [],
    })),
  );
  act(() => {
    void first.result.current.saveVersion("Good 5V");
  });
  const goodId = first.result.current.active.versions[0]!.id;
  act(() =>
    first.result.current.edit((d) => ({ ...d, parts: d.parts.map((p) => ({ ...p, voltage: 9 })) })),
  );
  act(() => {
    void first.result.current.saveVersion("Bad 9V");
  });
  expect(first.result.current.active.versions).toHaveLength(2);
  act(() => {
    expect(first.result.current.restoreVersion(goodId)).toBe(true);
  });
  await waitFor(() =>
    expect(
      JSON.parse(localStorage.getItem("hardwaremate.lab.project.v1")!).circuits.find(
        (c: { id: string }) => c.id === first.result.current.active.id,
      ).data.parts[0].voltage,
    ).toBe(5),
  );
  expect(first.result.current.dirty).toBe(false);
  first.unmount();
  const reloaded = renderHook(() => useProject());
  expect(reloaded.result.current.active.data.parts[0]!.voltage).toBe(5);
  expect(reloaded.result.current.active.versions.map((v) => v.label).sort()).toEqual([
    "Bad 9V",
    "Good 5V",
  ]);
  reloaded.unmount();
  localStorage.clear();
});
