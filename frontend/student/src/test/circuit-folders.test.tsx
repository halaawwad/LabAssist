import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useProject } from "../lib/lab/useProject";
beforeEach(() => {
  localStorage.clear();
  vi.stubEnv("VITE_AUTH_MODE", "demo");
});
it("keeps previous designs together and does not duplicate unchanged saves", () => {
  const { result } = renderHook(() => useProject());
  act(() => {
    void result.current.save();
  });
  const original = structuredClone(result.current.active.data);
  const version = result.current.active.versions[0]!.id;
  act(() => result.current.edit((d) => ({ ...d, parts: d.parts.slice(0, 1), wires: [] })));
  act(() => {
    void result.current.save();
  });
  expect(result.current.active.versions).toHaveLength(2);
  act(() => {
    void result.current.save();
  });
  expect(result.current.active.versions).toHaveLength(2);
  act(() => result.current.openSavedCircuit(result.current.active.id, version));
  expect(result.current.active.data).toEqual(original);
  expect(result.current.active.versions).toHaveLength(2);
  expect(JSON.parse(localStorage.getItem("hardwaremate.lab.project.v1")!).circuits[0].data).toEqual(
    original,
  );
});
it("persists new folders and renamed folders", () => {
  const { result } = renderHook(() => useProject());
  act(() => {
    void result.current.createCircuit("Sensor experiment");
  });
  const id = result.current.active.id;
  act(() => {
    void result.current.renameCircuit(id, "Sensor revised");
  });
  const saved = JSON.parse(localStorage.getItem("hardwaremate.lab.project.v1")!);
  expect(saved.circuits.find((c: { id: string }) => c.id === id).name).toBe("Sensor revised");
});
