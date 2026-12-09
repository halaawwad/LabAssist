import { DEFAULT_KNOWLEDGE, type WiringKnowledge } from "./knowledge-store";
import type { ArchiveData } from "../../../../shared/contracts/circuits";
import type { Model } from "./engine";
export const nodeKey = (id: string, index: number) => JSON.stringify([id, index]);
/** Definite ideal connectivity only. Resistors are edges, never ideal wires unless explicitly zero ohms. */
export function buildCircuitGraph(
  data: ArchiveData,
  models: Model[],
  possibleSwitch?: string,
  knowledge: WiringKnowledge = DEFAULT_KNOWLEDGE,
) {
  const parts = new Map(data.parts.map((p) => [p.id, p]));
  const modelMap = new Map(models.map((m) => [JSON.stringify([m.id, m.version]), m]));
  const model = (id: string) => {
    const p = parts.get(id);
    const m = p && modelMap.get(JSON.stringify([p.type, p.modelVersion ?? 1]));
    if (!m) throw Error("Unresolved model in electrical graph");
    return m;
  };
  const parent = new Map<string, string>(),
    rank = new Map<string, number>();
  const find = (n: string): string => {
    if (!parent.has(n)) {
      parent.set(n, n);
      return n;
    }
    let r = n;
    while (parent.get(r) !== r) r = parent.get(r)!;
    let c = n;
    while (parent.get(c) !== c) {
      const next = parent.get(c)!;
      parent.set(c, r);
      c = next;
    }
    return r;
  };
  const union = (a: string, b: string) => {
    const x = find(a),
      y = find(b);
    if (x === y) return;
    const rx = rank.get(x) ?? 0,
      ry = rank.get(y) ?? 0;
    if (rx < ry) parent.set(x, y);
    else {
      parent.set(y, x);
      if (rx === ry) rank.set(x, rx + 1);
    }
  };
  for (const p of data.parts) {
    const m = model(p.id);
    const nets = new Map<string, string>();
    const definitions = new Map(m.definition.pins?.map((p) => [p.name, p]) ?? []);
    for (const pin of m.pins) {
      const key = nodeKey(p.id, pin.index);
      find(key);
      const explicit = definitions.get(pin.name)?.internalNet;
      const group =
        explicit ??
        (["arduino-uno", "arduino-nano", "arduino-mega", "esp32"].includes(p.type) &&
        (p.modelVersion ?? 1) === 1 &&
        pin.kind === "ground"
          ? "board-common-ground"
          : undefined);
      if (group) {
        const first = nets.get(group);
        if (first) union(first, key);
        else nets.set(group, key);
      }
    }
    const aliases =
      knowledge.componentSpecs?.find(
        (s) => s.model === p.type && s.modelVersion === (p.modelVersion ?? 1),
      )?.internalAliases ?? [];
    for (const names of aliases) {
      const connected = names
        .map((name) => m.pins.find((pin) => pin.name === name))
        .filter((pin): pin is Model["pins"][number] => !!pin);
      for (const pin of connected.slice(1))
        union(nodeKey(p.id, connected[0].index), nodeKey(p.id, pin.index));
    }
    const names =
      p.type === "power-switch"
        ? ["IN", "OUT"]
        : p.type === "push-button"
          ? m.pins.map((p) => p.name)
          : [];
    if (names.length === 2 && (p.enabled === true || p.id === possibleSwitch)) {
      const a = m.pins.find((x) => x.name === names[0]),
        b = m.pins.find((x) => x.name === names[1]);
      if (a && b) union(nodeKey(p.id, a.index), nodeKey(p.id, b.index));
    }
    if (p.type.startsWith("resistor-") && p.resistance === 0 && m.pins.length === 2)
      union(nodeKey(p.id, m.pins[0].index), nodeKey(p.id, m.pins[1].index));
  }
  for (const w of data.wires) {
    for (const e of [w.from, w.to])
      if (
        !model(e.partId).pins.some(
          (p) => p.index === e.pin && (e.pinName === undefined || e.pinName === p.name),
        )
      )
        throw Error("Unresolved canonical electrical endpoint");
    union(nodeKey(w.from.partId, w.from.pin), nodeKey(w.to.partId, w.to.pin));
  }
  const net = (id: string, pin: number) => find(nodeKey(id, pin));
  const members = new Map<string, { partId: string; pin: Model["pins"][number] }[]>();
  for (const p of data.parts)
    for (const pin of model(p.id).pins) {
      const root = net(p.id, pin.index);
      const list = members.get(root) ?? [];
      list.push({ partId: p.id, pin });
      members.set(root, list);
    }
  return {
    net,
    find,
    members,
    model,
    parts,
    wireIds: (root: string) =>
      data.wires.filter((w) => net(w.from.partId, w.from.pin) === root).map((w) => w.id),
  };
}
