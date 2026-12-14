import type { ArchiveData } from "../../../../shared/contracts/circuits";
import type { WiringFinding } from "../../../../shared/contracts/circuit-advisory";
import type { Model } from "./engine";
import type { WiringKnowledge } from "./knowledge-types";
import type { AnalysisConditions } from "./conditions";
import { buildCircuitGraph } from "./graph";
import { solveDc, type ResistorBranch, type VoltageBoundary } from "./dc-solver";
type Add = (
  code: string,
  severity: WiringFinding["severity"],
  parts: string[],
  wires: string[],
  pins: string[],
  evidence: string[],
  detail?: string,
) => void;
type Rail = { net: string; ref: string; value: number; partId: string; pin: number };
/** General resistive networks, solved independently per connected electrical domain. */
export function passiveDcChecks(
  data: ArchiveData,
  models: Model[],
  k: WiringKnowledge,
  c: AnalysisConditions,
  rails: Rail[],
  add: Add,
) {
  if (!c.virtualProfiles) return;
  const g = buildCircuitGraph(data, models, undefined, k);
  const rs: ResistorBranch[] = data.parts
    .filter(
      (p) => (p.type.startsWith("resistor-") || p.type === "ldr-bare") && (p.resistance ?? 0) > 0,
    )
    .map((p) => {
      const [a, b] = g.model(p.id).pins;
      return { id: p.id, a: g.net(p.id, a!.index), b: g.net(p.id, b!.index), ohms: p.resistance! };
    });
  const owners = new Map(rs.map(r=>[r.id,r.id]));
  for(const p of data.parts.filter(p=>p.type==='potentiometer')){
    const position=p.potentiometerPosition;
    if(position===undefined || position<0 || position>1 || !Number.isFinite(position))continue;
    const total=p.resistance??10000; // Explicit catalog virtual 10 kohm preset, not an arbitrary physical pot.
    if(!(total>0))continue;
    const pins=g.model(p.id).pins,w=pins.find(p=>p.name==='WIPER'),a=pins.find(p=>p.name==='END1'),b=pins.find(p=>p.name==='END2');if(!w||!a||!b)continue;
    owners.set(p.id+':END1',p.id);owners.set(p.id+':END2',p.id);
    if(position<1)rs.push({id:p.id+':END1',a:g.net(p.id,a.index),b:g.net(p.id,w.index),ohms:total*(1-position)});
    if(position>0)rs.push({id:p.id+':END2',a:g.net(p.id,w.index),b:g.net(p.id,b.index),ohms:total*position});
  }
  const unique = new Map<string, VoltageBoundary>();
  for (const r of rails)
    if (r.net !== r.ref)
      !unique.has([r.net, r.ref, r.value].join("|")) &&
        unique.set([r.net, r.ref, r.value].join("|"), {
          id: r.partId + ":" + r.pin,
          a: r.net,
          b: r.ref,
          volts: r.value,
        });
  const sources = [...unique.values()],
    seen = new Set<string>();
  for (const root of rs.flatMap((r) => [r.a, r.b])) {
    if (seen.has(root)) continue;
    const region = new Set([root]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const b of [...rs, ...sources])
        if (region.has(b.a) || region.has(b.b))
          for (const n of [b.a, b.b])
            if (!region.has(n)) {
              region.add(n);
              changed = true;
            }
    }
    for (const n of region) seen.add(n);
    const resistors = rs.filter((r) => region.has(r.a)),
      vs = sources.filter((s) => region.has(s.a));
    if (!vs.length) continue;
    // Nonlinear components in this domain are handled by the LED solver, not silently ignored as open circuits.
    if (
      data.parts.some(
        (p) =>
          p.type.startsWith("led-") &&
          g.model(p.id).pins.some((pin) => region.has(g.net(p.id, pin.index))),
      )
    )
      continue;
    const fixedNodes = new Set(vs.flatMap((v) => [v.a, v.b]));
    const unmodeled = data.parts.filter(
      (p) =>
        !resistors.some((r) => r.id === p.id || r.id.startsWith(p.id+":")) &&
        ![
          "power-source",
          "power-switch",
          "push-button",
          "breadboard",
          "breadboard-400",
          "arduino-uno",
          "arduino-nano",
          "arduino-mega",
          "esp32",
          "esp8266",
          "raspberry-pi-4",
        ].includes(p.type) &&
        g.model(p.id).pins.some((pin) => {
          const n = g.net(p.id, pin.index);
          return region.has(n) && !fixedNodes.has(n);
        }),
    );
    if (unmodeled.length) {
      add(
        "DC_UNSUPPORTED",
        "information",
        unmodeled.map((p) => p.id),
        [...region].flatMap((n) => g.wireIds(n)),
        [],
        ["net-rules"],
        "An unmodeled load is attached to an internal resistive node. Its loading may change node voltage and current; an unloaded numerical operating point is not asserted.",
      );
      continue;
    }
    try {
      const solution = solveDc(resistors, vs, vs[0]!.b);
      const ids = [...new Set(resistors.map((r) => owners.get(r.id)!))],
        wires = [...new Set([...region].flatMap((n) => g.wireIds(n)))];
      for (const s of vs) {
        const demand = Math.max(0, -solution.sourceCurrents.get(s.id)!);
        const owner = s.id.slice(0, s.id.lastIndexOf(":")),
          parallel=rails.filter(r=>r.net===s.a&&r.ref===s.b&&r.value===s.volts).length>1,
          limit = parallel?undefined:c.sourceLimitsA?.[owner];
        const text = `Ideal resistive DC source demand I=${(demand * 1000).toFixed(2)} mA (${Number((demand * 1000).toPrecision(6))} mA); ${limit === undefined ? "source current capacity unknown" : `declared source capacity ${(limit * 1000).toFixed(2)} mA`}. Only modeled resistive loads are counted; unmodeled component consumption is excluded. ${parallel?'Parallel boundary: individual source-current allocation is unknown; this is combined network demand. ':''}Voltage is an ideal boundary; overload results are hypothetical demand, not achievable regulated operation.`;
        add(
          limit !== undefined && demand > limit + 1e-10 ? "POWER_BUDGET" : "DC_ESTIMATE",
          limit !== undefined && demand > limit + 1e-10 ? "error" : "information",
          [owner, ...ids],
          wires,
          [],
          ["net-rules"],
          text,
        );
      }
      for (const r of resistors) {
        const va = solution.voltages.get(r.a)!,
          vb = solution.voltages.get(r.b)!,
          amps = (va - vb) / r.ohms,
          power = amps ** 2 * r.ohms,
          rating = c.resistorPowerW?.[r.id];
        add(
          "DC_ESTIMATE",
          "information",
          [owners.get(r.id)!],
          wires,
          [],
          ["net-rules"],
          `Linear resistor ${r.ohms} ohm: I=${(Math.abs(amps) * 1000).toFixed(2)} mA; P=${power.toFixed(6)} W; terminal potentials ${va.toFixed(3)} V / ${vb.toFixed(3)} V, relative to the selected domain return.`,
        );
        if (rating !== undefined && power > rating)
          add(
            "RESISTOR_POWER",
            "error",
            [owners.get(r.id)!],
            wires,
            [],
            ["net-rules"],
            `${power.toFixed(6)} W > declared ${rating} W`,
          );
      }
      for (const p of data.parts)
        for (const pin of g.model(p.id).pins) {
          const n = g.net(p.id, pin.index);
          if (
            !region.has(n) ||
            !(
              c.pinFunctions?.[p.id]?.[pin.name] === "adc" ||
              c.highImpedanceInputs?.[p.id]?.includes(pin.name)
            )
          )
            continue;
          const ground = g.model(p.id).pins.find((pin) => pin.kind === "ground");
          if (!ground || g.net(p.id, ground.index) !== vs[0]!.b) {
            add(
              "GROUND",
              "warning",
              [p.id],
              g.wireIds(n),
              [p.id + ":" + pin.name],
              ["net-rules"],
              "ADC receiver reference is not connected to the solved domain return; no ADC input voltage is asserted.",
            );
            continue;
          }
          const v = solution.voltages.get(n);
          if (v !== undefined)
            add(
              "DC_ESTIMATE",
              "information",
              [p.id, ...ids],
              wires,
              [p.id + ":" + pin.name],
              ["net-rules"],
              `High-impedance virtual ADC measurement ${Number(v.toPrecision(6))} V (${v.toFixed(3)} V); input loading/ADC acquisition is not simulated.`,
            );
        }
    } catch {
      add(
        "DC_UNSUPPORTED",
        "information",
        resistors.map((r) => r.id),
        [...region].flatMap((n) => g.wireIds(n)),
        [],
        ["net-rules"],
        "Floating, conflicting or unsupported resistive domain: no numerical result is asserted.",
      );
    }
  }
  // A measurement clamped directly to the known return is zero even when another sensor model is unknown.
  for (const p of data.parts)
    for (const pin of g.model(p.id).pins)
      if (c.pinFunctions?.[p.id]?.[pin.name] === "adc") {
        const n = g.net(p.id, pin.index);
        if (rails.some((r) => r.ref === n))
          add(
            "DC_ESTIMATE",
            "information",
            [p.id],
            g.wireIds(n),
            [p.id + ":" + pin.name],
            ["net-rules"],
            "ADC net is clamped to its known domain return: 0 V. The sensor transfer function is not established.",
          );
      }
}
