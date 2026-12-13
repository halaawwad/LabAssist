import { thevenin } from "./dc-solver";
import type { ArchiveData } from "../../../../shared/contracts/circuits";
import type { WiringFinding } from "../../../../shared/contracts/circuit-advisory";
import type { Model } from "./engine";
import type { WiringKnowledge } from "./knowledge-types";
import type { AnalysisConditions } from "./conditions";
import { buildCircuitGraph } from "./graph";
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
/** Direction-aware net checks. Catalog geometry is never used as a current/voltage rating. */
export function atlasRemediationChecks(
  data: ArchiveData,
  models: Model[],
  k: WiringKnowledge,
  c: AnalysisConditions,
  rails: Rail[],
  add: Add,
  requested: AnalysisConditions = {},
) {
  // These additional terminal mappings are declared educational profiles, not anonymous physical module ratings.
  if (!c.virtualProfiles) return;
  const g = buildCircuitGraph(data, models, undefined, k);
  const spec = (id: string) =>
    k.componentSpecs?.find(
      (s) =>
        s.model === g.parts.get(id)?.type &&
        (g.parts.get(id)?.modelVersion ?? 1) === s.modelVersion,
    );
  const label = (id: string, p: Model["pins"][number]) => id + ":" + p.name;
  const connected = (id: string, p: Model["pins"][number]) =>
    g.wireIds(g.net(id, p.index)).length > 0;
  const domain = (type: string) =>
    ["arduino-uno", "arduino-nano", "arduino-mega"].includes(type)
      ? 5
      : ["esp32", "esp8266", "raspberry-pi-4", "esp8266-module", "rfid-rc522"].includes(type)
        ? 3.3
        : undefined;
  for (const [id, address] of Object.entries(requested.i2cAddresses ?? {})) {
    const actual = c.i2cAddresses?.[id];
    if (actual !== undefined && actual !== address) {
      const pins = g.model(id).pins.filter((p) => ["AD0", "SDO"].includes(p.name));
      add(
        "I2C_ADDRESS",
        "error",
        [id],
        pins.flatMap((p) => g.wireIds(g.net(id, p.index))),
        pins.map((p) => label(id, p)),
        [g.parts.get(id)?.type === "bmp280" ? "bmp280-address-1.26" : "mpu6050-address-3.4"],
        `Declared firmware address 0x${address.toString(16)} does not match the hardware-strapped address 0x${actual.toString(16)}. Correct the address selection or firmware, not an arbitrary wire.`,
      );
    }
  }
  for (const part of data.parts) {
    const pins = g.model(part.id).pins,
      ground = pins.find((p) => p.kind === "ground" || ["VIN-", "IN-"].includes(p.name));
    for (const p of pins.filter((p) => connected(part.id, p))) {
      const n = g.net(part.id, p.index),
        members = g.members.get(n) ?? [],
        cap = spec(part.id)?.capabilities;
      if (p === ground)
        for (const r of rails.filter((r) => r.net === n && r.value > 0 && r.partId !== part.id)) {
          const power = pins.filter(
            (x) => x.kind === "power" || ["VIN+", "IN+", "VCC"].includes(x.name),
          );
          if (power.some((x) => g.net(part.id, x.index) === r.ref))
            add(
              "POLARITY",
              "error",
              [part.id, r.partId],
              g.wireIds(n),
              [
                label(part.id, p),
                ...power
                  .filter((x) => g.net(part.id, x.index) === r.ref)
                  .map((x) => label(part.id, x)),
              ],
              ["net-rules"],
              "Reverse supply: the ground terminal is on the positive rail and the supply input is on the source return.",
            );
        }
      const isGpio = cap?.gpio.includes(p.name) || cap?.inputOnly.includes(p.name);
      const supply3 =
        ["esp8266-module", "nrf24l01", "rfid-rc522"].includes(part.type) && p.name === "VCC";
      const logicReceiver =
        part.type === "rfid-rc522" && ["MOSI", "SCK", "SDA_SS", "RST"].includes(p.name);
      const max = isGpio ? domain(part.type) : logicReceiver ? 3.3 : supply3 ? 3.6 : undefined;
      const ev =
        part.type === "raspberry-pi-4"
          ? "pi-header"
          : part.type === "esp8266" || part.type === "esp8266-module"
            ? "esp8266ex"
            : part.type === "rfid-rc522"
              ? "mfrc522-chip"
              : part.type === "nrf24l01"
                ? "nrf24l01-spec"
                : "esp32-io";
      if (max !== undefined && ground)
        for (const r of rails.filter(
          (r) => r.net === n && r.ref === g.net(part.id, ground.index) && r.value > max,
        ))
          add(
            "VOLTAGE",
            "error",
            [r.partId, part.id],
            g.wireIds(n),
            [label(part.id, p)],
            [ev],
            `${r.value} V; 0–${max} V; ${isGpio ? "nominal-domain screening, not absolute maximum" : "conditional virtual supply range; exact module variant required"}`,
          );
      const variableInput =
        (["sg90", "mg995"].includes(part.type) && p.name === "SIGNAL") ||
        (["dht11", "dht22"].includes(part.type) && p.name === "DATA") ||
        p.kind === "sda" ||
        p.kind === "scl";
      if (
        variableInput &&
        members.some(
          (x) => x.partId !== part.id && (x.pin.kind === "ground" || x.pin.kind === "power"),
        )
      ) {
        const peer = members.find(
          (x) => x.partId !== part.id && (x.pin.kind === "ground" || x.pin.kind === "power"),
        )!;
        add(
          "SIGNAL_CONSTANT",
          "error",
          [part.id, peer.partId],
          g.wireIds(n),
          [label(part.id, p), label(peer.partId, peer.pin)],
          ["net-rules"],
          "A communication/control line is clamped to a constant rail; it cannot carry the required changing waveform.",
        );
      }
      const output =
        (p.direction === "out" && !["power", "ground", "motor"].includes(p.kind)) ||
        (["pir", "ir-obstacle"].includes(part.type) && p.name === "OUT") ||
        (["flame", "mq2", "soil", "ldr"].includes(part.type) && p.name === "DO");
      if (output && rails.some((r) => r.net === n && r.partId !== part.id && r.value > 0))
        add(
          "POWER_SIGNAL",
          "error",
          [part.id, ...rails.filter((r) => r.net === n).map((r) => r.partId)],
          g.wireIds(n),
          [label(part.id, p)],
          ["net-rules", "catalog-connectors"],
          "A driven signal output is directly tied to a supply rail; this is potential output contention, not a GPIO-powered load.",
        );
      // Signal voltage is propagated from an operating output domain, never from the receiving GPIO itself.
      if ((isGpio || logicReceiver) && ground)
        for (const peer of members) {
          if (peer.partId === part.id) continue;
          const owner = g.parts.get(peer.partId)!;
          const peerGround = g.model(peer.partId).pins.find((x) => x.kind === "ground");
          if (!peerGround || g.net(peer.partId, peerGround.index) !== g.net(part.id, ground.index))
            continue;
          const fn = c.pinFunctions?.[peer.partId]?.[peer.pin.name];
          const outputDomain = domain(owner.type);
          const powered =
            rails.some((r) => r.partId === owner.id && r.value === outputDomain) ||
            (owner.type === "hc-sr04" &&
              rails.some(
                (r) =>
                  r.net ===
                    g.net(owner.id, g.model(owner.id).pins.find((x) => x.name === "VCC")!.index) &&
                  r.value === 5,
              ));
          const high = owner.type === "hc-sr04" && peer.pin.name === "ECHO" ? 5 : outputDomain;
          if (
            high !== undefined &&
            max !== undefined &&
            high > max &&
            powered &&
            (owner.type === "hc-sr04" ||
              ["gpio-output", "uart-tx", "spi-mosi", "spi-sck", "spi-cs"].includes(fn ?? ""))
          )
            add(
              "VOLTAGE",
              "error",
              [owner.id, part.id],
              g.wireIds(n),
              [label(owner.id, peer.pin), label(part.id, p)],
              [ev, owner.type === "hc-sr04" ? "hc-sr04-elecfreaks" : "uno-io"],
              `${high} V; 0–${max} V; source output domain exceeds receiver domain; use a documented level translator.`,
            );
        }
    }
    if (["led-red", "led-green"].includes(part.type)) {
      if (part.type === "led-green") {
        const ap = pins.find((x) => x.name === "ANODE"),
          cp = pins.find((x) => x.name === "CATHODE");
        if (ap && cp)
          try {
            const rs = data.parts
              .filter(
                (x) =>
                  (x.type.startsWith("resistor-") || x.type === "ldr-bare") &&
                  (x.resistance ?? 0) > 0,
              )
              .map((x) => {
                const [a, b] = g.model(x.id).pins;
                return {
                  id: x.id,
                  a: g.net(x.id, a!.index),
                  b: g.net(x.id, b!.index),
                  ohms: x.resistance!,
                };
              });
            const vs = rails
              .filter((r) => r.net !== r.ref)
              .map((r, i) => ({ id: "rail" + i, a: r.net, b: r.ref, volts: r.value }));
            const th = thevenin(rs, vs, g.net(part.id, ap.index), g.net(part.id, cp.index));
            if (th.volts < 0)
              add(
                "DC_LED_POLARITY",
                "warning",
                [part.id, ...th.resistors.map((x) => x.id)],
                data.wires.map((w) => w.id),
                [label(part.id, ap), label(part.id, cp)],
                ["led-series"],
                "Reversed LED polarity across its resistive source network; forward current is not claimed and reverse rating is unknown.",
              );
          } catch {}
      }
      const a = pins.find((p) => p.name === "ANODE"),
        b = pins.find((p) => p.name === "CATHODE");
      if (a && b)
        for (const r of rails) {
          const an = g.net(part.id, a.index),
            bn = g.net(part.id, b.index);
          if (an === r.ref && bn === r.net && r.value > 0)
            add(
              "DC_LED_POLARITY",
              "warning",
              [part.id, r.partId],
              [...g.wireIds(an), ...g.wireIds(bn)],
              [label(part.id, a), label(part.id, b)],
              ["led-series"],
              "LED polarity is reversed relative to the known source; reverse voltage/current rating is not established.",
            );
          if (an === r.net && bn === r.ref && r.value > 0)
            add(
              "DC_LED_LIMIT",
              "error",
              [part.id, r.partId],
              [...g.wireIds(an), ...g.wireIds(bn)],
              [label(part.id, a), label(part.id, b)],
              ["led-series"],
              "LED is directly across an ideal source without an effective series current limiter; no finite operating current is asserted.",
            );
        }
    }
    if (part.type === "dht22" && c.componentVariants?.[part.id] === "adafruit-guide-dht22") {
      const dataPin = pins.find((p) => p.name === "DATA");
      if (dataPin) {
        const n = g.net(part.id, dataPin.index);
        const pull = data.parts.some(
          (r) =>
            r.type.startsWith("resistor-") &&
            (r.resistance ?? 0) > 0 &&
            g.model(r.id).pins.some((pin) => g.net(r.id, pin.index) === n) &&
            g
              .model(r.id)
              .pins.some((pin) =>
                rails.some((rail) => rail.net === g.net(r.id, pin.index) && rail.value > 0),
              ),
        );
        if (!pull)
          add(
            "PULLUP",
            "warning",
            [part.id],
            g.wireIds(n),
            [label(part.id, dataPin)],
            ["adafruit-dht"],
            "Selected bare-sensor guide requires a pull-up for DATA. No external pull-up path is present; an undocumented internal MCU pull-up is not assumed sufficient.",
          );
      }
    }
    if (part.type === "bmp280") {
      if (c.componentVariants?.[part.id] === "labassist-bmp280-bare-v1") {
        const vcc = pins.find((p) => p.name === "VCC");
        const fact = k.facts.find((f) => f.id === "bmp280-chip-vdd");
        if (vcc && fact && ground)
          for (const r of rails.filter(
            (r) => r.net === g.net(part.id, vcc.index) && r.ref === g.net(part.id, ground.index),
          ))
            if (r.value > fact.max! || r.value < fact.min!)
              add(
                "VOLTAGE",
                "error",
                [part.id, r.partId],
                g.wireIds(r.net),
                [label(part.id, vcc)],
                ["bmp280-chip"],
                `${r.value} V; ${fact.min}–${fact.max} V; explicitly selected virtual bare-chip power-terminal mapping; not a breakout rating.`,
              );
      }

      const cs = pins.find((p) => p.name === "CSB");
      if (
        cs &&
        ground &&
        g.net(part.id, cs.index) === g.net(part.id, ground.index) &&
        pins.some((p) => ["SDA", "SCL"].includes(p.name) && connected(part.id, p))
      )
        add(
          "FUNCTION_MODE",
          "error",
          [part.id],
          g.wireIds(g.net(part.id, cs.index)),
          [label(part.id, cs)],
          ["bmp280-chip"],
          "CSB is held LOW while I2C lines are wired: the documented I2C interface selection requires CSB HIGH.",
        );
    }
    if (part.type === "lcd-1602") {
      const rw = pins.find((p) => p.name === "RW");
      if (
        rw &&
        rails.some((r) => r.net === g.net(part.id, rw.index) && r.value > 0) &&
        (c.interfaceModes?.[part.id] === "lcd4-write" ||
          pins.some(
            (p) =>
              /^D[4-7]$/.test(p.name) &&
              (g.members.get(g.net(part.id, p.index)) ?? []).some(
                (x) => c.pinFunctions?.[x.partId]?.[x.pin.name] === "gpio-output",
              ),
          ))
      )
        add(
          "LCD_RW",
          "error",
          [part.id],
          g.wireIds(g.net(part.id, rw.index)),
          [label(part.id, rw)],
          ["catalog-connectors"],
          "RW HIGH selects a read cycle while connected controller data lines are declared outputs; use RW LOW for the intended write configuration.",
        );
    }
    if (["stepper", "l298n"].includes(part.type)) {
      const names = part.type === "stepper" ? ["VCC"] : ["VS"];
      for (const name of names) {
        const p = pins.find((x) => x.name === name);
        if (
          p &&
          !connected(part.id, p) &&
          data.wires.some((w) => w.from.partId === part.id || w.to.partId === part.id)
        )
          add(
            "SUPPLY_UNKNOWN",
            "information",
            [part.id],
            [],
            [label(part.id, p)],
            ["net-rules"],
            "Motor/coil power input is disconnected; logic control wiring does not establish a load-current path.",
          );
      }
    }
    if (part.type === "stepper")
      for (const p of pins) {
        const n = g.net(part.id, p.index);
        if ((g.members.get(n) ?? []).some((x) => g.parts.get(x.partId)?.type === "tb6600"))
          add(
            "STEPPER_DRIVER",
            "error",
            [
              part.id,
              ...(g.members.get(n) ?? [])
                .filter((x) => g.parts.get(x.partId)?.type === "tb6600")
                .map((x) => x.partId),
            ],
            g.wireIds(n),
            [label(part.id, p)],
            ["catalog-connectors"],
            "The catalog 28BYJ-48 is the five-wire common-tap configuration. A TB6600 bipolar driver requires an appropriately configured bipolar winding; this unchanged common-tap model is not a supported pairing.",
          );
      }
  }
}
