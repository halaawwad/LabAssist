import VIRTUAL_PROFILES from "./data/wiring-virtual-profiles.v9.json";
import type { ArchiveData } from "../../../../shared/contracts/circuits";
import type { Model } from "./engine";
import type { AnalysisConditions } from "./conditions";
import type { WiringKnowledge } from "./knowledge-types";
import { buildCircuitGraph } from "./graph";
export function inferVirtualInputs(
  input: ArchiveData,
  models: Model[],
  k: WiringKnowledge,
  declared: AnalysisConditions,
) {
  const data = {
    ...input,
    parts: input.parts.map((p) =>
      p.type.startsWith("resistor-") &&
      p.resistance === undefined &&
      ["resistor-220", "resistor-10k", "resistor-variable"].includes(p.type)
        ? {
            ...p,
            resistance:
              VIRTUAL_PROFILES.presets.resistors[
                p.type as keyof typeof VIRTUAL_PROFILES.presets.resistors
              ],
          }
        : p,
    ),
  };
  const g = buildCircuitGraph(data, models, undefined, k);
  const inferred: Record<string, Record<string, string>> = {};
  const resistorEdges = data.parts
    .filter((p) => p.type.startsWith("resistor-") && (p.resistance ?? 0) > 0)
    .flatMap((p) => {
      const [a, b] = g.model(p.id).pins;
      return a && b ? [[g.net(p.id, a.index), g.net(p.id, b.index)]] : [];
    });
  for (const board of data.parts) {
    if (
      ![
        "arduino-uno",
        "arduino-nano",
        "arduino-mega",
        "esp32",
        "esp8266",
        "raspberry-pi-4",
      ].includes(board.type)
    )
      continue;
    for (const pin of g.model(board.id).pins) {
      if (["power", "ground", "passive"].includes(pin.kind)) continue;
      const root = g.net(board.id, pin.index),
        members = g.members.get(root) || [];
      const choices = new Set<string>();
      for (const peer of members) {
        if (peer.partId === board.id) continue;
        const p = g.parts.get(peer.partId)!;
        if (
          (p.type === "hc-sr04" && peer.pin.name === "ECHO") ||
          (["pir", "ir-obstacle"].includes(p.type) && peer.pin.name === "OUT") ||
          (["flame", "mq2", "soil", "ldr"].includes(p.type) && peer.pin.name === "DO")
        )
          choices.add("gpio-input");
        else if (
          (p.type === "hc-sr04" && peer.pin.name === "TRIG") ||
          (["relay", "relay-2", "relay-8", "l298n", "uln2003"].includes(p.type) &&
            /^(IN[0-9]*|ENA|ENB)$/.test(peer.pin.name)) ||
          (p.type === "tb6600" && ["PUL+", "DIR+", "ENA+"].includes(peer.pin.name))
        )
          choices.add("gpio-output");
        else if (["sg90", "mg995"].includes(p.type) && peer.pin.name === "SIGNAL")
          choices.add("servo-control");
        else if (
          (p.type === "lm35" && peer.pin.name === "OUT") ||
          (["AO", "WIPER"].includes(peer.pin.name) &&
            !["arduino-uno", "arduino-nano", "arduino-mega"].includes(p.type)) ||
          (p.type === "ldr-bare" && peer.pin.name === "P2") ||
          (p.type === "water-level" && peer.pin.name === "SIG") ||
          (peer.pin.kind === "analog" && peer.pin.direction === "out")
        )
          choices.add("adc");
        else if (peer.pin.name === "DATA" && ["dht11", "dht22"].includes(p.type))
          choices.add("gpio-bidirectional");
        else if (peer.pin.kind === "sda") choices.add("i2c-sda");
        else if (peer.pin.kind === "scl" && peer.pin.name !== "GPIO11_SCLK") choices.add("i2c-scl");
        else if (peer.pin.kind === "tx") choices.add("uart-rx");
        else if (peer.pin.kind === "rx") choices.add("uart-tx");
        else if (["MOSI", "MISO", "SCK", "SCLK", "CS", "CSN", "SS"].includes(peer.pin.name))
          choices.add(
            "spi-" +
              (
                {
                  MOSI: "mosi",
                  MISO: "miso",
                  SCK: "sck",
                  SCLK: "sck",
                  CS: "cs",
                  CSN: "cs",
                  SS: "cs",
                } as Record<string, string>
              )[peer.pin.name],
          );
        else if (["digital", "pwm"].includes(peer.pin.kind) && peer.pin.direction === "in")
          choices.add("gpio-output");
        else if (["digital", "pwm"].includes(peer.pin.kind) && peer.pin.direction === "out")
          choices.add("gpio-input");
      }
      const reachable = new Set([root]);
      for (let i = 0; i < resistorEdges.length; i++)
        for (const edge of resistorEdges) {
          if (reachable.has(edge[0]!)) reachable.add(edge[1]!);
          if (reachable.has(edge[1]!)) reachable.add(edge[0]!);
        }
      if (
        [...reachable].some((n) =>
          (g.members.get(n) || []).some((x) => g.parts.get(x.partId)?.type.startsWith("led-")),
        )
      )
        choices.add("gpio-output");
      if (
        !choices.size &&
        k.componentSpecs
          ?.find((s) => s.model === board.type)
          ?.capabilities?.adc.includes(pin.name) &&
        members.some((x) => g.parts.get(x.partId)?.type.startsWith("resistor-"))
      )
        choices.add("adc");
      if (choices.size === 1) {
        let choice = [...choices][0]!;
        const fixed = k.componentSpecs?.find((s) => s.model === board.type)?.capabilities?.uart[
          pin.name
        ];
        if (choice.startsWith("uart-") && fixed) choice = "uart-" + fixed;
        (inferred[board.id] ??= {})[pin.name] = choice;
      }
    }
  }
  const hardwareAddresses: Record<string, number> = {};
  for (const part of data.parts) {
    const selector = part.type === "mpu6050" ? "AD0" : part.type === "bmp280" ? "SDO" : undefined;
    if (!selector) continue;
    const pins = g.model(part.id).pins,
      select = pins.find((p) => p.name === selector),
      ground = pins.find((p) => p.kind === "ground"),
      vcc = pins.find((p) => p.name === "VCC");
    if (!select || !ground || !vcc) continue;
    const n = g.net(part.id, select.index),
      lo = g.net(part.id, ground.index),
      hi = g.net(part.id, vcc.index);
    if (lo === hi) continue;
    if (part.type === "bmp280") {
      const cs = pins.find((p) => p.name === "CSB");
      if (!cs || g.net(part.id, cs.index) !== hi) continue;
    }
    if (n === lo || n === hi) {
      const fact = k.facts.find((f) => f.model === part.type && f.quantity === "i2c_strap_address");
      const address = fact?.mapping?.[n === hi ? "1" : "0"];
      if (address && /^0x[0-9a-f]+$/i.test(address)) hardwareAddresses[part.id] = Number(address);
    }
  }
  const pinFunctions = Object.fromEntries(
    [...new Set([...Object.keys(inferred), ...Object.keys(declared.pinFunctions ?? {})])].map(
      (id) => [id, { ...inferred[id], ...declared.pinFunctions?.[id] }],
    ),
  );
  return {
    data,
    conditions: {
      ...declared,
      pinFunctions,
      i2cAddresses: { ...declared.i2cAddresses, ...hardwareAddresses },
    },
  };
}
