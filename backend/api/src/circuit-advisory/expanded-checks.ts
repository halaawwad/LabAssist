import {assessCurrentBudget} from './current-bounds';
import {virtualControllerProfiles} from './connection-knowledge';
import type { ArchiveData } from "../../../../shared/contracts/circuits";
import type { WiringFinding, PinRoles } from "../../../../shared/contracts/circuit-advisory";
import type { WiringKnowledge } from "./knowledge-types";
import type { AnalysisConditions } from "./conditions";
import { buildCircuitGraph } from "./graph";
import type { Model } from "./engine";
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
/** Additional proof obligations over electrical nets; never treats catalog draw/maxCurrent as measured data. */
export function expandedChecks(
  data: ArchiveData,
  models: Model[],
  k: WiringKnowledge,
  roles: PinRoles,
  c: AnalysisConditions,
  rails: Rail[],
  add: Add,
) {
  const g = buildCircuitGraph(data, models, undefined, k),
    spec = (id: string) => {
      const p = g.parts.get(id)!;
      return k.componentSpecs?.find(
        (s) => s.model === p.type && s.modelVersion === (p.modelVersion ?? 1),
      );
    };
  const label = (id: string, p: Model["pins"][number]) => id + ":" + p.name;
  // Activate the existing approved reference-guide supply facts; never use renderer voltage metadata.
  if(c.virtualProfiles)for(const part of data.parts){const guide=k.facts.find(f=>f.model===part.type&&f.modelVersion===(part.modelVersion??1)&&f.quantity==='guide_supply'&&f.unit==='V'&&f.min!==undefined&&f.max!==undefined);if(!guide)continue;
   const vp=g.model(part.id).pins.find(p=>guide.pins.includes(p.name)),ground=g.model(part.id).pins.find(p=>p.name==='GND');if(!vp||!ground)continue;
   const n=g.net(part.id,vp.index),ref=g.net(part.id,ground.index),source=rails.find(r=>r.net===n&&r.ref===ref);if(!source)continue;
   if(source.value<guide.min!||source.value>guide.max!)add('VOLTAGE','error',[part.id,source.partId],[...new Set([...g.wireIds(n),...g.wireIds(ref)])],[label(part.id,vp),label(part.id,ground)],guide.evidenceIds,source.value+' V; '+guide.min+'–'+guide.max+' V reference-guide supply. Applies to the selected educational sensor reference; not a manufacturer absolute-maximum claim. Physical variant,source capacity and signal conditions remain separate.');
  }

  const connected = (id: string, pin: number) =>
    data.wires.some(
      (w) =>
        (w.from.partId === id && w.from.pin === pin) || (w.to.partId === id && w.to.pin === pin),
    );
  const rootRail = (id: string, pin: number) => rails.find((r) => r.net === g.net(id, pin));
  const pins = (id: string) => g.model(id).pins;
  const ground = (id: string) => pins(id).find((p) => p.kind === "ground");
  const common = (a: string, b: string) => {
    const x = ground(a),
      y = ground(b);
    return !!x && !!y && g.net(a, x.index) === g.net(b, y.index);
  };
  const references = (id: string) =>
    spec(id)?.evidenceIds.length ? spec(id)!.evidenceIds : ["catalog-connectors"];
  const fn = (id: string, p: Model["pins"][number]) => c.pinFunctions?.[id]?.[p.name];
  const proto = (id: string, p: Model["pins"][number]): string | undefined => {
    const assigned = fn(id, p);
    if (
      assigned?.startsWith("spi-") ||
      assigned?.startsWith("i2c-") ||
      assigned?.startsWith("uart-")
    )
      return assigned;
    if (assigned) return undefined;
    const cap = spec(id)?.capabilities;
    for (const protocol of ["i2c", "spi", "uart"] as const) {
      const role = cap?.[protocol]?.[p.name];
      if (role) return protocol + "-" + role;
    }
    if(p.kind==='spi'||!spec(id)?.capabilities){
      const named:Record<string,string>={MOSI:'mosi',MISO:'miso',SCK:'sck',SCLK:'sck',CS:'cs',CSN:'cs',SDA_SS:'cs'};
      if(named[p.name])return 'spi-'+named[p.name];
    }
    if (p.kind === "sda") return "i2c-sda";
    if (p.kind === "scl" && p.name !== "GPIO11_SCLK") return "i2c-scl";
    if (p.kind === "tx") return "uart-tx";
    if (p.kind === "rx") return "uart-rx";
    return undefined;
  };
  for (const part of data.parts) {
    const s = spec(part.id),
      m = g.model(part.id),
      used = m.pins.filter((p) => connected(part.id, p.index));
    if (!used.length)
      add(
        "INCOMPLETE",
        "information",
        [part.id],
        [],
        [],
        ["net-rules"],
        "No connected terminals: " + part.id,
      );
    const selected = (
      k["electricalVariants"] as
        { id: string; model: string; verificationStatus: string }[] | undefined
    )?.find((v) => v.id === c.componentVariants?.[part.id] && v.model === part.type);
    if (s?.identityConflict && !selected)
      add("IDENTITY", "information", [part.id], [], [], references(part.id), s.catalogName);
    if (part.type === "breadboard" || part.type === "breadboard-400")
      add(
        "BREADBOARD",
        "information",
        [part.id],
        [],
        [],
        ["net-rules"],
        "Catalog strip/rail layout only; physical center splits and contact ratings are unknown.",
      );
    if (c.externalBoardPower?.[part.id])
      add(
        "DECLARED_BUDGET",
        "information",
        [part.id],
        [],
        [],
        ["net-rules"],
        "Declared USB boundary: " +
          c.externalBoardPower[part.id]!.operatingCondition +
          "; source current limit and total downstream loads are not automatically certified.",
      );
    const declared = c.componentParameters?.[part.id];
    if (declared) {
      add(
        "MODEL",
        "information",
        [part.id],
        [],
        [],
        ["catalog-connectors"],
        "User-declared parameters; not manufacturer-verified: " + declared.source,
      );
      for (const name of declared.powerInputPins ?? []) {
        const pin = m.pins.find((p) => p.name === name);
        if (!pin) throw Error("Unknown configured canonical power input");
        const rail = rootRail(part.id, pin.index),
          pg = ground(part.id);
        if (
          rail &&
          pg &&
          g.net(part.id, pg.index) === rail.ref &&
          ((declared.supplyMinV !== undefined && rail.value < declared.supplyMinV) ||
            (declared.supplyMaxV !== undefined && rail.value > declared.supplyMaxV))
        )
          add(
            "VOLTAGE",
            "error",
            [part.id],
            g.wireIds(rail.net),
            [label(part.id, pin)],
            ["catalog-connectors"],
            "Supply outside explicitly declared component range; declaration is not a verified manufacturer rating.",
          );
      }
    }
    for (const name of Object.keys(c.pinFunctions?.[part.id] ?? {}))
      if (!m.pins.some((p) => p.name === name)) throw Error("Unknown canonical function pin");
    for (const p of used) {
      const selected = fn(part.id, p),
        cap = s?.capabilities;
      if(selected && !cap && ["gpio-output","pwm","software-pwm","servo-control","uart-tx"].includes(selected)) {
        const inputOnly=k.facts.find(f=>f.model===part.type&&f.modelVersion===(part.modelVersion??1)&&f.quantity==="fixed_direction"&&f.direction==="input"&&f.pins.includes(p.name));
        if(inputOnly)add("CAPABILITY","error",[part.id],g.wireIds(g.net(part.id,p.index)),[label(part.id,p)],inputOnly.evidenceIds,"Source-documented input-only terminal cannot drive an output waveform.");
      }
      if (selected && cap) {
        const required =
          selected === "adc"
            ? "adc"
            : selected === "pwm"
              ? "pwm"
              : selected.startsWith("gpio-") || selected === "software-pwm" || selected === "servo-control"
                ? "gpio"
                : undefined;
        if (required && !cap[required].includes(p.name))
          add(
            "CAPABILITY",
            "error",
            [part.id],
            g.wireIds(g.net(part.id, p.index)),
            [label(part.id, p)],
            [cap.evidence],
            selected,
          );
        if ((["gpio-output", "gpio-bidirectional", "pwm", "software-pwm", "servo-control", "uart-tx", "spi-mosi", "spi-sck", "spi-cs", "i2c-sda", "i2c-scl"].includes(selected)) && cap.inputOnly.includes(p.name))
          add(
            "CAPABILITY",
            "error",
            [part.id],
            g.wireIds(g.net(part.id, p.index)),
            [label(part.id, p)],
            [cap.evidence],
            "Input-only pin",
          );
        if(c.virtualProfiles&&part.type==='esp32'&&selected==='adc'&&['GPIO0','GPIO2','GPIO4','GPIO12','GPIO13','GPIO14','GPIO15','GPIO25','GPIO26','GPIO27'].includes(p.name))add('ADC2_CONDITION','warning',[part.id],g.wireIds(g.net(part.id,p.index)),[label(part.id,p)],['esp32-gpio-matrix'],'ADC2 is conditional on Wi-Fi not owning the peripheral.');
        if (selected === "software-pwm")
          add("CAPABILITY_UNKNOWN", "information", [part.id], g.wireIds(g.net(part.id,p.index)), [label(part.id,p)], [cap.evidence], "Software-timed waveform declared; GPIO output capability does not prove driver timing, pulse width, frequency or concurrent peripheral compatibility.");
        const protocol = selected.startsWith("i2c-")
          ? "i2c"
          : selected.startsWith("spi-")
            ? "spi"
            : selected.startsWith("uart-")
              ? "uart"
              : undefined;
        const flexible=c.virtualProfiles&&(part.type==='esp32'||part.type==='esp8266'&&protocol==='i2c')&&protocol&&cap.gpio.includes(p.name)&&(!cap.inputOnly.includes(p.name)||['uart-rx','spi-miso'].includes(selected));
        if(protocol&&cap[protocol][p.name]!==selected.slice(protocol.length+1)&&!(selected==='spi-cs'&&cap.gpio.includes(p.name))){
          if(flexible)add('FLEXIBLE_BUS','information',[part.id],g.wireIds(g.net(part.id,p.index)),[label(part.id,p)],[cap.evidence],selected+'; configurable peripheral routing requires matching firmware. This is an operating note, not a wiring fault; timing, pull-ups and voltage levels are checked separately.');
          else add('CAPABILITY','error',[part.id],g.wireIds(g.net(part.id,p.index)),[label(part.id,p)],[cap.evidence],selected+' is not a documented hardware mapping');
        }

      } else if (selected && !cap)
        add(
          "CAPABILITY_UNKNOWN",
          "information",
          [part.id],
          [],
          [label(part.id, p)],
          references(part.id),
          selected,
        );
      if (p.kind === "power" && p.direction === "in" && !rootRail(part.id, p.index))
        add(
          "SUPPLY_UNKNOWN",
          "information",
          [part.id],
          g.wireIds(g.net(part.id, p.index)),
          [label(part.id, p)],
          references(part.id),
        );
    }
    if (
      (part.type === "power-switch" || part.type === "push-button") &&
      part.enabled === undefined
    ) {
      const possible = buildCircuitGraph(data, models, part.id, k);
      for (const src of data.parts.filter(
        (p) => p.type === "power-source" && (p.voltage ?? 0) > 0,
      )) {
        const plus = g.model(src.id).pins.find((p) => p.name === "PLUS"),
          minus = g.model(src.id).pins.find((p) => p.name === "MINUS");
        if (
          plus &&
          minus &&
          g.net(src.id, plus.index) !== g.net(src.id, minus.index) &&
          possible.net(src.id, plus.index) === possible.net(src.id, minus.index)
        )
          add(
            "CONDITIONAL_SHORT",
            "warning",
            [src.id, part.id],
            data.wires.map((w) => w.id),
            [],
            ["net-rules"],
          );
      }
    }
    if (
      [
        "dc-motor",
        "water-pump",
        "stepper",
        "sg90",
        "mg995",
        "relay",
        "relay-2",
        "relay-8",
        "l298n",
        "tb6600",
        "uln2003",
      ].includes(part.type) &&
      used.length
    ) {
      add(
        "PROTECTION_UNKNOWN",
        "information",
        [part.id],
        [],
        [],
        references(part.id),
        "Verify stall/inrush, driver, suppression, supply and thermal mounting against exact module.",
      );
    }
  }
  // Bus checking works across whole nets, including breadboard strips.
  const i2cNets = new Map<string, { partId: string; pin: Model["pins"][number]; role: string }[]>();
  for (const [root, members] of g.members) {
    const bus = members.map((x) => ({ ...x, role: proto(x.partId, x.pin) })).filter((x) => x.role);
    const signals = new Set(bus.map((x) => x.role));
    if (signals.has("i2c-sda") && signals.has("i2c-scl"))
      add(
        "BUS_CROSSED",
        "error",
        [...new Set(bus.map((x) => x.partId))],
        g.wireIds(root),
        bus.map((x) => label(x.partId, x.pin)),
        ["i2c-standard"],
      );
    const spi = [...signals].filter((x) => x?.startsWith("spi-"));
    if (spi.length > 1)
      add(
        "BUS_CROSSED",
        "error",
        [...new Set(bus.map((x) => x.partId))],
        g.wireIds(root),
        bus.map((x) => label(x.partId, x.pin)),
        ["catalog-connectors"],
        "Different SPI signal roles share a net",
      );
    const uart = bus.filter((x) => x.role?.startsWith("uart-"));
    if (uart.length > 1 && uart.every((x) => x.role === "uart-rx"))
      add(
        "UART_NO_DRIVER",
        "information",
        uart.map((x) => x.partId),
        g.wireIds(root),
        uart.map((x) => label(x.partId, x.pin)),
        ["catalog-connectors"],
      );
    if (uart.filter((x) => x.role === "uart-tx").length > 1)
      add(
        "DIRECTION",
        "error",
        uart.map((x) => x.partId),
        g.wireIds(root),
        uart.map((x) => label(x.partId, x.pin)),
        ["catalog-connectors"],
      );
    const i2c = bus.filter((x) => x.role?.startsWith("i2c-")) as {
      partId: string;
      pin: Model["pins"][number];
      role: string;
    }[];
    if (new Set(i2c.map((x) => x.partId)).size > 1) i2cNets.set(root, i2c);
    // Inductive loads reached through shared strip/wire paths still cannot be GPIO-powered.
    const gpios = members.filter((x) => spec(x.partId)?.capabilities?.gpio.includes(x.pin.name));
    const loads = members.filter((x) =>
      ["dc-motor", "water-pump"].includes(g.parts.get(x.partId)!.type),
    );
    if (gpios.length && loads.length && !rails.some(r=>r.net===root&&r.value>0))
      add(
        "LOAD",
        "error",
        [...new Set([...gpios, ...loads].map((x) => x.partId))],
        g.wireIds(root),
        [...gpios, ...loads].map((x) => label(x.partId, x.pin)),
        ["l298-scope"],
      );
  }
  const busSignatures = new Set<string>();
  for (const [root, members] of i2cNets) {
    const devices = [...new Set(members.map((x) => x.partId))],
      signature = devices.sort().join("|") + ":" + members[0]!.role;
    if (busSignatures.has(signature)) continue;
    busSignatures.add(signature);
    const pullups = data.parts
      .filter((p) => p.type.startsWith("resistor-") && (p.resistance ?? 0) > 0)
      .flatMap((p) => {
        const [a, b] = pins(p.id);
        if (!a || !b) return [];
        const na = g.net(p.id, a.index),
          nb = g.net(p.id, b.index),
          rail = rails.find((r) => (na === root && nb === r.net) || (nb === root && na === r.net));
        return rail ? [{ ohms: p.resistance!, rail }] : [];
      });
    if (
      pullups.some((p) => p.rail.value > 3.3) &&
      members.some((m) => g.parts.get(m.partId)?.type === "esp32" && m.pin.name.startsWith("GPIO"))
    )
      add(
        "VOLTAGE",
        "error",
        devices,
        g.wireIds(root),
        members.map((x) => label(x.partId, x.pin)),
        ["esp32-io", "i2c-standard"],
        "Pull-up rail exceeds ESP32 nominal GPIO domain; confirm exact allowed input conditions.",
      );
    if (!pullups.length)
      add(
        "I2C_PULLUP",
        "information",
        devices,
        g.wireIds(root),
        members.map((x) => label(x.partId, x.pin)),
        ["i2c-standard"],
        "Pull-ups may be onboard but are not documented by this graph.",
      );
    else if (c.busFrequencyHz === undefined || c.busCapacitancePf === undefined)
      add(
        "I2C_TIMING",
        "information",
        devices,
        g.wireIds(root),
        [],
        ["i2c-standard"],
        "Need clock and capacitance; resistor presence alone does not prove timing.",
      );
    else {
      const resistance = 1 / pullups.reduce((n, p) => n + 1 / p.ohms, 0),
        riseNs = 0.8473 * resistance * c.busCapacitancePf * 1e-3;
      const maxRise =
        c.busFrequencyHz <= 100000
          ? 1000
          : c.busFrequencyHz <= 400000
            ? 300
            : c.busFrequencyHz <= 1000000
              ? 120
              : null;
      if (maxRise === null)
        add(
          "I2C_TIMING",
          "information",
          devices,
          g.wireIds(root),
          [],
          ["i2c-standard"],
          "High-speed modes need a separate supported timing model.",
        );
      else if (riseNs > maxRise)
        add(
          "I2C_TIMING",
          "error",
          devices,
          g.wireIds(root),
          [],
          ["i2c-standard"],
          `RC rise ${riseNs.toFixed(1)} ns > ${maxRise} ns`,
        );
    }
    const targets = devices.filter((id) => !spec(id)?.capabilities);
    const addresses = new Map<number, string>();
    for (const id of targets) {
      const address = c.i2cAddresses?.[id];
      if (address === undefined)
        add("I2C_ADDRESS", "information", [id], g.wireIds(root), [], ["i2c-standard"]);
      else if (addresses.has(address))
        add(
          "I2C_ADDRESS",
          "error",
          [addresses.get(address)!, id],
          g.wireIds(root),
          [],
          ["i2c-standard"],
          "Duplicate declared address " + address,
        );
      else addresses.set(address, id);
    }
  }
  // Isolated resistive branches: I=V/R and P=V²/R only when both terminals have known rails with the same return.
  for (const p of data.parts.filter((p) => p.type.startsWith("resistor-"))) {
    const [a, b] = pins(p.id);
    if (!a || !b || p.resistance === undefined || p.resistance <= 0) continue;
    const ra = rails.find((r) => r.net === g.net(p.id, a.index)),
      rb = rails.find((r) => r.net === g.net(p.id, b.index));
    const aGround = rails.find((r) => r.ref === g.net(p.id, a.index)),
      bGround = rails.find((r) => r.ref === g.net(p.id, b.index));
    let voltage: number | undefined;
    if (ra && bGround && ra.ref === bGround.ref) voltage = ra.value;
    else if (rb && aGround && rb.ref === aGround.ref) voltage = rb.value;
    else if (ra && rb && ra.ref === rb.ref) voltage = Math.abs(ra.value - rb.value);
    if (voltage === undefined) continue;
    const power = (voltage * voltage) / p.resistance,
      rating = c.resistorPowerW?.[p.id];
    if (rating === undefined)
      add(
        "RESISTOR_POWER",
        "information",
        [p.id],
        [],
        [],
        ["net-rules"],
        `Ideal DC estimate ${power.toFixed(6)} W; resistor rating/derating unknown.`,
      );
    else if (power > rating)
      add(
        "RESISTOR_POWER",
        "error",
        [p.id],
        [],
        [],
        ["net-rules"],
        `Ideal DC ${power.toFixed(6)} W > declared ${rating} W`,
      );
  }
  // Complete source budget needs every powered consumer's bounded current AND its return path.
  for (const rail of rails.filter((r) => g.parts.get(r.partId)?.type === "power-source")) {
    const consumers = data.parts.filter(
      (p) =>
        p.id !== rail.partId &&
        pins(p.id).some(
          (pin) =>
            ((pin.kind === "power" && pin.direction === "in") || !!c.currentProfilesA?.[p.id] || !!c.loadCurrentsA?.[p.id]) && g.net(p.id, pin.index) === rail.net,
        ),
    );
    if (!consumers.length) continue;
    const returned=(p:typeof consumers[number])=>{const pg=ground(p.id);return pg?g.net(p.id,pg.index)===rail.ref:["dc-motor","water-pump","buzzer"].includes(p.type)&&pins(p.id).length===2&&pins(p.id).some(pin=>g.net(p.id,pin.index)===rail.ref);};
    if(c.sourceCapacitiesA?.[rail.partId]||consumers.some(p=>c.currentProfilesA?.[p.id])){
      const loadProfiles=consumers.map(p=>returned(p)?c.currentProfilesA?.[p.id]:undefined),missingParts=consumers.filter((p,i)=>!loadProfiles[i]);
      const analyzed=assessCurrentBudget(loadProfiles.filter((x):x is NonNullable<typeof x>=>!!x),c.sourceCapacitiesA?.[rail.partId]);
      const result=missingParts.length&&analyzed.status!=='overload'?{...analyzed,status:"needs_information" as const}:analyzed;
      const severity=result.status==='overload'?'error':missingParts.length?'information':result.status==='potential_overload'?'warning':'information';
      add(result.status==='within_capacity'&&!missingParts.length?'DECLARED_BUDGET':'POWER_BUDGET',severity,[rail.partId,...consumers.map(p=>p.id)],g.wireIds(rail.net),[],['net-rules'],'Current-envelope analysis: '+JSON.stringify(result)+(missingParts.length?'; missing bounded load/return: '+missingParts.map(p=>p.id).join(','):'')+' '+result.scope);
      continue;
    }
    const limit=c.sourceLimitsA?.[rail.partId];
    let total=0,minimumTotal=0,complete=limit!==undefined;
    for(const p of consumers){const load=c.loadCurrentsA?.[p.id];if(!load||!returned(p))complete=false;else{total+=load.max;minimumTotal+=load.min;}}
    const tolerance=32*Number.EPSILON*Math.max(Math.abs(total),Math.abs(limit??0),Number.MIN_VALUE);
    const parts=[rail.partId,...consumers.map(p=>p.id)];
    if(!complete){if(limit!==undefined&&minimumTotal>limit+tolerance)add('POWER_BUDGET','error',parts,g.wireIds(rail.net),[],['net-rules'],'Known returned-load minimum '+minimumTotal+' A alone exceeds source capacity '+limit+' A. Additional unknown loads cannot remove this overload; complete demand remains unresolved.');add('POWER_BUDGET','information',parts,g.wireIds(rail.net),[],['net-rules'],'Missing operating inputs: '+[...(limit===undefined?['sourceLimitsA['+rail.partId+'] in A']:[]),...consumers.filter(p=>!c.loadCurrentsA?.[p.id]).map(p=>'loadCurrentsA['+p.id+'] {min,max,operatingCondition}; total input including downstream loads'),...consumers.filter(p=>!returned(p)).map(p=>p.id+': established source-reference return')].join('; '));}
    else if(total>limit!+tolerance)add('POWER_BUDGET',minimumTotal>limit!+tolerance?'error':'warning',parts,g.wireIds(rail.net),[],['net-rules'],'Declared load interval '+minimumTotal+'–'+total+' A versus source capacity '+limit+' A. '+(minimumTotal>limit!+tolerance?'The declared minimum exceeds capacity: overload follows under these declared operating conditions.':'Only the upper bound exceeds capacity: possible overload or insufficient worst-case design margin, not a confirmed actual load current.')+' Current state and manufacturer verification are not inferred.');
    else add('DECLARED_BUDGET','information',[rail.partId],[],[],['net-rules'],'Conditional arithmetic only: '+total+' A <= '+limit+' A. Source and load declarations are not manufacturer verification.');
  }
  // Two-resistor divider is supported as an ideal high-impedance ADC network, never as a supply or general level shifter.
  for (const p of data.parts) {
    for (const pin of pins(p.id)) {
      if (!c.highImpedanceInputs?.[p.id]?.includes(pin.name)) continue;
      const root = g.net(p.id, pin.index),
        branches = data.parts.filter(
          (r) =>
            r.type.startsWith("resistor-") &&
            (r.resistance ?? 0) > 0 &&
            pins(r.id).some((n) => g.net(r.id, n.index) === root),
        );
      if (branches.length !== 2) {
        add(
          "DIVIDER",
          "information",
          [p.id],
          g.wireIds(root),
          [label(p.id, pin)],
          ["arduino-analog"],
          "Only an isolated two-resistor divider is supported.",
        );
        continue;
      }
      const otherLoads = (g.members.get(root) ?? []).filter(
        (x) =>
          !branches.some((b) => b.id === x.partId) &&
          !(x.partId === p.id && x.pin.index === pin.index),
      );
      const pg = ground(p.id);
      if (otherLoads.length) {
        add(
          "DIVIDER",
          "information",
          [p.id],
          g.wireIds(root),
          [label(p.id, pin)],
          ["arduino-analog"],
          "Additional node loading is outside the supported unloaded divider model.",
        );
        continue;
      }
      const ends = branches.map((r) => {
        const other = pins(r.id).find((n) => g.net(r.id, n.index) !== root);
        return { part: r, other: other ? g.net(r.id, other.index) : root };
      });
      const supply = rails.find(
        (s) => ends.some((e) => e.other === s.net) && ends.some((e) => e.other === s.ref),
      );
      if (!supply) {
        add(
          "DIVIDER",
          "information",
          [p.id],
          [],
          [],
          ["arduino-analog"],
          "Divider reference or supply is not established.",
        );
        continue;
      }
      if (!pg || g.net(p.id, pg.index) !== supply.ref) {
        add(
          "GROUND",
          "warning",
          [p.id],
          g.wireIds(root),
          [label(p.id, pin)],
          ["net-rules"],
          "Divider receiver return is not established.",
        );
        continue;
      }
      const top = ends.find((e) => e.other === supply.net)!,
        bottom = ends.find((e) => e.other === supply.ref)!;
      const estimate =
        (supply.value * bottom.part.resistance!) / (top.part.resistance! + bottom.part.resistance!);
      const cap = spec(p.id)?.capabilities;
      if (!cap?.adc.includes(pin.name)) {
        add(
          "CAPABILITY",
          "error",
          [p.id],
          g.wireIds(root),
          [label(p.id, pin)],
          references(p.id),
          "Declared ADC node is not a documented ADC-capable pin",
        );
        continue;
      }
      if (["arduino-uno", "arduino-nano", "arduino-mega"].includes(p.type) && estimate > 5)
        add(
          "ADC_RANGE",
          "error",
          [p.id, top.part.id, bottom.part.id],
          g.wireIds(root),
          [label(p.id, pin)],
          ["arduino-analog"],
          `Ideal unloaded ${estimate.toFixed(4)} V exceeds default 5 V reference; actual reference and settling still require confirmation.`,
        );
      else
        add(
          "DIVIDER",
          "information",
          [p.id, top.part.id, bottom.part.id],
          g.wireIds(root),
          [label(p.id, pin)],
          ["arduino-analog"],
          `Ideal unloaded ${estimate.toFixed(4)} V; loading, resistor tolerance and reference are not verified.`,
        );
    }
  }
}
