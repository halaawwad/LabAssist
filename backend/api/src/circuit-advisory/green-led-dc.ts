import type { ArchiveData } from "../../../../shared/contracts/circuits";
import type { Model } from "./engine";
import type { WiringKnowledge } from "./knowledge-types";
import type { WiringFinding } from "../../../../shared/contracts/circuit-advisory";
import { buildCircuitGraph } from "./graph";
import { thevenin } from "./dc-solver";
type Add = (
  code: string,
  severity: WiringFinding["severity"],
  parts: string[],
  wires: string[],
  pins: string[],
  evidence: string[],
  detail?: string,
) => void;
export function greenLedDc(
  data: ArchiveData,
  models: Model[],
  k: WiringKnowledge,
  rails: { net: string; ref: string; value: number; partId: string; pin: number }[],
  add: Add,
) {
  const g = buildCircuitGraph(data, models, undefined, k);
  for (const p of data.parts.filter((p) => p.type === "led-green")) {
    const a = g.model(p.id).pins.find((p) => p.name === "ANODE"),
      b = g.model(p.id).pins.find((p) => p.name === "CATHODE");
    if (!a || !b) continue;
    const rs = data.parts
      .filter((p) => p.type.startsWith("resistor-") && (p.resistance ?? 0) > 0)
      .map((p) => {
        const [a, b] = g.model(p.id).pins;
        return {
          id: p.id,
          a: g.net(p.id, a!.index),
          b: g.net(p.id, b!.index),
          ohms: p.resistance!,
        };
      });
    const seen = new Set<string>();
    const vs = rails
      .filter((r) => r.net !== r.ref)
      .filter((r) => {
        const key = [r.net, r.ref, r.value].join("|");
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((r, i) => ({ id: "rail" + i, a: r.net, b: r.ref, volts: r.value }));
    try {
      const th = thevenin(rs, vs, g.net(p.id, a.index), g.net(p.id, b.index));
      if (th.volts < 0 || th.ohms < 1e-6) continue;
      const current = Math.max(0, (th.volts - 2.2) / th.ohms);
      add(
        current > 0.02 ? "DC_LED_CURRENT" : "DC_ESTIMATE",
        current > 0.02 ? "error" : "information",
        [p.id, ...th.resistors.map((r) => r.id)],
        data.wires.map((w) => w.id),
        [p.id + ":ANODE", p.id + ":CATHODE"],
        ["led-series", "net-rules"],
        `Declared educational green-LED fixed-drop preset Vf=2.2 V; I=${(current * 1000).toFixed(2)} mA. 20mA is a screening target, not a manufacturer rating. This atlas preset is not inferred from color or mesh and is not a physical operating guarantee.`,
      );
    } catch {
      add(
        "DC_UNSUPPORTED",
        "information",
        [p.id],
        [],
        [],
        ["net-rules"],
        "Green-LED virtual model has no complete supported source/return path.",
      );
    }
  }
}
