import { act, renderHook } from "@testing-library/react";
import { useProject } from "../lib/lab/useProject";
import { expect, it } from "vitest";
import rows from "./fixtures/shopmate-circuits.json";
import { archiveDataForViewer, type ArchiveCircuit } from "../../../../shared/circuits/archive";
import { CATALOG_MAP } from "../lib/lab/catalog";
import { validate } from "../lib/lab/validate";
it("resolves every named pin and retains connected progressive versions", () => {
  expect(rows).toHaveLength(3);
  for (const circuit of rows as unknown as ArchiveCircuit[]) {
    expect(circuit.versions).toHaveLength(3);
    const versions = [...circuit.versions].reverse();
    for (const v of versions) {
      const data = archiveDataForViewer(v.data, CATALOG_MAP);
      expect(data.wires.length).toBeGreaterThan(0);
      for (const wire of data.wires) {
        for (const end of [wire.from, wire.to]) {
          const p = data.parts.find((p) => p.id === end.partId)!;
          expect(CATALOG_MAP[p.type]!.pins[end.pin]!.name).toBe(end.pinName);
        }
      }
      const result = validate(data);
      expect(
        result.issues.filter((i) => i.severity === "error"),
        v.label,
      ).toEqual([]);
    }
    expect(versions[2]!.data.parts.length).toBeGreaterThan(versions[0]!.data.parts.length);
  }
});

it("keeps archived snapshots read only without replacing personal browser storage", () => {
  const key = "hardwaremate.lab.project.v1";
  localStorage.setItem(key, "personal-circuit-storage");
  const { result, unmount } = renderHook(() => useProject(rows as unknown as ArchiveCircuit[]));
  const before = JSON.stringify(result.current.active.data),
    count = result.current.project.circuits.length;
  act(() => {
    result.current.edit((d) => ({ ...d, parts: [] }));
    result.current.save();
    result.current.saveVersion("Not allowed");
    result.current.createCircuit("Not allowed");
    result.current.renameCircuit(result.current.active.id, "Not allowed");
  });
  expect(result.current.readOnly).toBe(true);
  expect(JSON.stringify(result.current.active.data)).toBe(before);
  expect(result.current.project.circuits).toHaveLength(count);
  expect(result.current.dirty).toBe(false);
  expect(localStorage.getItem(key)).toBe("personal-circuit-storage");
  unmount();
  localStorage.removeItem(key);
});
