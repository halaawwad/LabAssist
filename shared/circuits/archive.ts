import type { ArchiveData } from "../contracts/circuits";
export type { ArchiveData, ArchiveCircuit } from "../contracts/circuits";
/** Persisted DB pin order and the renderer's legacy order can differ. Resolve by explicit name. */
export function archiveDataForViewer(
  data: ArchiveData,
  catalog: Record<string, { pins: { name: string }[] }>,
): ArchiveData {
  return {
    ...data,
    wires: data.wires.map((w) => {
      const endpoint = (e: typeof w.from) => {
        const part = data.parts.find((p) => p.id === e.partId);
        if (!e.pinName) return e;
        const pin = part ? catalog[part.type]?.pins.findIndex((p) => p.name === e.pinName) : -1;
        if (pin === undefined || pin < 0) throw Error("Saved circuit refers to an unavailable pin");
        return { ...e, pin };
      };
      return { ...w, from: endpoint(w.from), to: endpoint(w.to) };
    }),
  };
}
