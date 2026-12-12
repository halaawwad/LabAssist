import { fallbackDiagram, validateDiagram, validateWiring, type GroundingContext } from "../../src/learning-hub/lesson-diagrams";
import { LESSON_SCHEMA, displayTopicTitle, focusTitles, taskTopics, topicKey, validateLesson } from "../../src/learning-hub/lesson-rules";

/** Sprint 8 acceptance feedback: topic-focused, visual lessons with validated diagrams and no invented wiring or links. */
const ctx = (extra: Partial<GroundingContext> = {}): GroundingContext => ({
  sourceIds: new Set(["catalog:esp32", "guide:esp32:pins", "datasheet:esp32:1"]),
  sourceText: "ESP32 module supply 3.3 V. Pins: GPIO4 (#4): io; GND: ground",
  verifiedText: new Map([["guide:esp32:pins", "ESP32 pin definitions GPIO4 (#4): io; GND: ground; 3V3: power"]]),
  urls: new Set(["https://example.org/esp32.pdf"]),
  ...extra,
});
const wiring = (pin: string, refs: string[]) => ({
  kind: "wiring",
  title: "Sensor to ESP32",
  caption: "Data line",
  nodes: [
    { id: "mcu", label: "ESP32", sublabel: "", role: "controller", pins: [{ id: "io", label: pin, function: "" }, { id: "gnd", label: "GND", function: "" }] },
    { id: "sensor", label: "Sensor", sublabel: "", role: "sensor", pins: [{ id: "out", label: "OUT", function: "" }, { id: "gnd", label: "GND", function: "" }] },
  ],
  edges: [
    { from: "sensor.out", to: "mcu.io", label: "data", color: "yellow", style: "solid", arrow: true },
    { from: "sensor.gnd", to: "mcu.gnd", label: "", color: "black", style: "solid", arrow: false },
  ],
  signals: [],
  legend: [{ color: "yellow", label: "Signal" }, { color: "black", label: "Ground" }, { color: "red", label: "Unused colour" }],
  sourceRefs: refs,
});

describe("lesson diagrams", () => {
  it("marks wiring verified only when a cited verified source shows every physical pin", () => {
    const verified = validateDiagram(wiring("GPIO4", ["guide:esp32:pins"]), ctx())!;
    expect(verified.evidence).toBe("verified");
    expect(verified.nodes[0]!.pins[0]!.label).toBe("GPIO4");
    // Legend keeps only colours that are drawn.
    expect(verified.legend.map((l) => l.color)).toEqual(["yellow", "black"]);

    // A pin the verified source does not show, or no verified citation, turns into an illustrative placeholder.
    for (const d of [wiring("GPIO15", ["guide:esp32:pins"]), wiring("GPIO4", ["catalog:esp32"]), wiring("GPIO4", ["invented:1"])]) {
      const v = validateDiagram(d, ctx())!;
      expect(v.evidence).toBe("illustrative");
      expect(v.nodes[0]!.pins[0]!.label).toBe("GPIO_x");
    }
    // Pin numbers must match exactly (GPIO4 does not verify GPIO41).
    expect(validateDiagram(wiring("GPIO41", ["guide:esp32:pins"]), ctx())!.evidence).toBe("illustrative");
  });

  it("drops broken references, unknown citations, unsourced values and bad colours", () => {
    const raw = wiring("VCC", ["catalog:esp32", "made-up"]);
    raw.edges.push({ from: "sensor.nope", to: "mcu.io", label: "", color: "yellow", style: "solid", arrow: true });
    raw.edges.push({ from: "mcu", to: "mcu.gnd", label: "", color: "yellow", style: "solid", arrow: true });
    raw.edges.push({ from: "ghost", to: "mcu", label: "", color: "neon" as never, style: "wavy" as never, arrow: true });
    raw.nodes.push({ id: "bad id!", label: "Broken", sublabel: "", role: "sensor", pins: [] });
    raw.nodes[1]!.label = "Sensor 12 V";
    const v = validateDiagram(raw, ctx())!;
    expect(v.edges).toHaveLength(2);
    expect(v.nodes.map((n) => n.id)).toEqual(["mcu", "sensor"]);
    expect(v.sourceRefs).toEqual(["catalog:esp32"]);
    expect(v.nodes[1]!.label).toBe("Sensor (see datasheet)");
    expect(v.evidence).toBe("illustrative");
  });

  it("rejects diagrams that cannot be drawn and supports waveforms and block diagrams", () => {
    expect(validateDiagram({ ...wiring("D7", []), edges: [] }, ctx())).toBeNull();
    expect(validateDiagram({ ...wiring("D7", []), kind: "spaceship" }, ctx())).toBeNull();
    expect(validateDiagram(null, ctx())).toBeNull();
    const wave = validateDiagram({ kind: "waveform", title: "PWM", caption: "", nodes: [], edges: [], signals: [{ label: "PWM", levels: [1, 1, 0, 0, 5, -1] }], legend: [], sourceRefs: [] }, ctx())!;
    expect(wave.signals[0]!.levels).toEqual([1, 1, 0, 0, 1, 0]);
    expect(validateDiagram({ kind: "waveform", title: "x", caption: "", nodes: [], edges: [], signals: [{ label: "x", levels: [1] }], legend: [], sourceRefs: [] }, ctx())).toBeNull();
    const block = validateDiagram({ kind: "block", title: "Flow", caption: "", nodes: [{ id: "a", label: "Sensor", sublabel: "", role: "sensor", pins: [] }, { id: "b", label: "MCU", sublabel: "", role: "controller", pins: [] }], edges: [{ from: "a", to: "b", label: "reads", color: "blue", style: "dashed", arrow: true }], signals: [], legend: [], sourceRefs: [] }, ctx())!;
    expect(block).toMatchObject({ kind: "block", evidence: "illustrative", edges: [{ style: "dashed" }] });
    expect(fallbackDiagram("Topic", ["A", "B"])).toMatchObject({ kind: "concept", evidence: "illustrative", edges: [{ from: "topic", to: "s1" }, { from: "topic", to: "s2" }] });
  });

  it("verifies wiring tables with the same rule", () => {
    const table = { rows: [{ from: "Sensor OUT", to: "ESP32 GPIO4", wire: "yellow", note: "" }, { from: "Sensor GND", to: "ESP32 GND", wire: "pink", note: "" }], sourceRefs: ["guide:esp32:pins"] };
    expect(validateWiring(table, ctx())).toMatchObject({ evidence: "verified", rows: [{ to: "ESP32 GPIO4", wire: "yellow" }, { wire: null }] });
    expect(validateWiring({ ...table, sourceRefs: [] }, ctx())).toMatchObject({ evidence: "illustrative", rows: [{ to: "ESP32 GPIO_x" }, { to: "ESP32 GND" }] });
    expect(validateWiring({ rows: [], sourceRefs: [] }, ctx())).toBeNull();
  });
});

describe("visual lessons", () => {
  const lesson = {
    overview: "Read https://invented.example/guide and https://example.org/esp32.pdf",
    sections: [{ kind: "COMPONENT", heading: "Pins", body: "Power it from 5 V.", code: "", sourceRefs: ["catalog:esp32"] }],
    keyPoints: ["Ground first"],
    pins: [{ pin: "GPIO4", function: "Digital input", sourceRefs: ["guide:esp32:pins"] }, { pin: "", function: "x", sourceRefs: [] }],
    wiring: { rows: [], sourceRefs: [] },
    steps: ["Connect GND", ""],
    testCode: { language: "cpp", code: "Serial.println(digitalRead(SENSOR_PIN));", expectedOutput: "0 or 1" },
    mistakes: ["Swapping VCC and GND"],
    safety: [],
    checklist: ["GND connected"],
    checks: [
      { question: "Which wire is ground?", options: ["Red", "Black"], answer: 1, explanation: "Black is ground." },
      { question: "Bad", options: ["Only"], answer: 0, explanation: "" },
      { question: "Out of range", options: ["A", "B"], answer: 4, explanation: "" },
    ],
    resources: ["datasheet:esp32:1", "invented:2"],
    diagrams: [wiring("GPIO4", ["guide:esp32:pins"]), { kind: "block", nodes: [], edges: [] }],
  };

  it("keeps the topic structure, grounds links and checks, and persists validated diagrams", () => {
    const v = validateLesson(lesson, { ...ctx(), topicKind: "component", title: "ESP32: how it works", parts: [{ key: "esp32", name: "ESP32" }] })!;
    expect(v.overview).not.toContain("invented.example");
    expect(v.overview).toContain("https://example.org/esp32.pdf");
    expect(v.sections[0]!.body).toBe("Power it from [value: check the datasheet].");
    expect(v).toMatchObject({ topicKind: "component", parts: [{ key: "esp32" }], steps: ["Connect GND"], resources: ["datasheet:esp32:1"], wiring: null });
    expect(v.pins).toEqual([{ pin: "GPIO4", function: "Digital input", sourceRefs: ["guide:esp32:pins"] }]);
    expect(v.checks).toHaveLength(1);
    expect(v.testCode).toMatchObject({ expectedOutput: "0 or 1" });
    expect(v.diagrams).toHaveLength(1);
    expect(v.diagrams![0]).toMatchObject({ kind: "wiring", evidence: "verified" });
  });

  it("falls back to a conceptual map when every model diagram is invalid", () => {
    const v = validateLesson({ ...lesson, diagrams: [{ kind: "wiring", nodes: [], edges: [] }] }, { ...ctx(), topicKind: "concept", title: "GPIO basics", parts: [] })!;
    expect(v.diagrams).toEqual([expect.objectContaining({ kind: "concept", title: "GPIO basics", evidence: "illustrative" })]);
  });

  it("uses a strict schema that both providers accept (every object closed, every property required)", () => {
    const walk = (node: any): void => {
      if (node?.type === "object") {
        expect(node.additionalProperties).toBe(false);
        expect([...node.required].sort()).toEqual(Object.keys(node.properties).sort());
        Object.values(node.properties).forEach(walk);
      }
      if (node?.type === "array") walk(node.items);
      expect(Array.isArray(node?.type)).toBe(false);
    };
    walk(LESSON_SCHEMA);
  });

  it("attaches the topic's own catalog part so retrieval and 3D Lab access stay on topic", () => {
    const parts = [{ key: "esp32", name: "ESP32 module" }, { key: "relay", name: "Relay" }];
    const topics = taskTopics({ title: "Wire the ESP32 module", description: "", category: "HARDWARE", learningFocus: "Relay coil basics", sourceRefs: ["catalog:relay"] }, parts);
    expect(topics.find((t) => t.title === "Wiring the ESP32 module")!.partKey).toBe("esp32");
    expect(topics.find((t) => t.title === "Relay: how it works")!.partKey).toBe("relay");
    expect(topics.find((t) => t.title === "Relay coil basics")!.partKey).toBe("relay");
    expect(topics.find((t) => t.kind === "concept" && t.titleAr)!.partKey).toBeNull();
  });
});

describe("standalone topic titles", () => {
  it("joins list continuations and drops leftover conjunctions without any AI call", () => {
    expect(focusTitles("Multimeter checks, probe placement, and probe variation; LED blink tests, and serial diagnostics").map((f) => f.title)).toEqual([
      "Multimeter checks",
      "Probe placement and probe variation",
      "LED blink tests and serial diagnostics",
    ]);
    expect(focusTitles("and serial diagnostics").map((f) => f.title)).toEqual(["Serial diagnostics"]);
    expect(focusTitles("GPIO, PWM، ADC").map((f) => f.title)).toEqual(["GPIO", "PWM", "ADC"]);
    expect(focusTitles("قراءة الحساس، و معايرة القيم").map((f) => f.title)).toEqual(["قراءة الحساس و معايرة القيم"]);
    expect(displayTopicTitle("and probe variation")).toBe("Probe variation");
    expect(displayTopicTitle("GPIO basics")).toBe("GPIO basics");
  });

  it("keeps lessons saved under the earlier fragment titles linked through alias keys", () => {
    const topics = taskTopics({ title: "Measure", description: "", category: "TESTING", learningFocus: "Probe placement, and probe variation", sourceRefs: [] }, []);
    const merged = topics.find((t) => t.title === "Probe placement and probe variation")!;
    expect(merged.aliasKeys).toEqual(expect.arrayContaining([topicKey("concept", "and probe variation"), topicKey("concept", "probe placement")]));
    expect(topics.find((t) => t.titleAr)!.aliasKeys).toBeUndefined();
  });
});
