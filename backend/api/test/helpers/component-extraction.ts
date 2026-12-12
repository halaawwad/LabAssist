/**
 * Deterministic fixtures for the Sprint 6 component extraction tests: a valid
 * Gemini extraction answer (legacy component fields + engineering contract) and a
 * fake Gemini client that returns it as a real API response would.
 */
type Evidence = { status: string; sourceIndex: number | null };
const documented = (sourceIndex = 0): Evidence => ({ status: "DOCUMENTED", sourceIndex });
const approximate: Evidence = { status: "APPROXIMATE", sourceIndex: null };

export function terminal(name: string, options: Partial<Record<string, unknown>> = {}) {
  return {
    id: name.toLowerCase(),
    name,
    number: null,
    kind: null,
    direction: null,
    function: null,
    voltageNominal: null,
    voltageMax: null,
    terminalType: "header-pin",
    positionMm: { x: 0, y: 0, z: 0 },
    exit: "-y",
    pitchMm: 2.54,
    featureId: null,
    geometryEvidence: approximate,
    electricalEvidence: { status: "UNKNOWN", sourceIndex: null },
    ...options,
  };
}

/** A minimal engineering model: one body, approximate geometry, optional terminals. */
export function engineering(options: { terminals?: unknown[]; dimensions?: Evidence; operatingVoltage?: unknown } = {}) {
  const dims = options.dimensions ?? approximate;
  return {
    identity: { canonicalName: "ignored", manufacturer: null, modelNumber: "ignored", packageType: null, revision: null, aliases: [] },
    dimensions: {
      width: { valueMm: 20, evidence: dims },
      height: { valueMm: 5, evidence: dims },
      depth: { valueMm: 20, evidence: dims },
      pcbThickness: null,
      toleranceMm: null,
    },
    bodies: [{
      id: "body",
      role: "main-body",
      shape: "box",
      axis: "y",
      sizeMm: { width: 20, height: 5, depth: 20 },
      cornerRadiusMm: 0,
      outlineMm: [],
      positionMm: { x: 0, y: 2.5, z: 0 },
      rotationDeg: { x: 0, y: 0, z: 0 },
      material: { kind: "plastic", color: "#112233", metalness: 0, roughness: 0.7 },
      cutouts: [],
      evidence: dims,
    }],
    features: [],
    markings: [],
    terminals: options.terminals ?? [],
    electrical: { operatingVoltage: options.operatingVoltage ?? null, ratings: [], interfaces: [] },
    improvements: ["Mechanical drawing"],
  };
}

/** A valid extraction answer for `manufacturer model`. */
export function extraction(manufacturer: string, model: string, extra: Record<string, unknown> = {}) {
  return {
    name: `${manufacturer} ${model}`,
    whatItIs: "A small electronic sensor module used for environmental measurements.",
    typicalPins: [],
    voltage: "Unknown",
    typicalUse: "Used in student projects to measure environmental conditions.",
    projectFit: "This module can provide measurements in a suitable project.",
    safetyNotes: ["Check the manufacturer documentation before connecting."],
    partSpec: {
      category: "Sensors",
      boardSizeMm: null,
      operatingVoltage: null,
      pins: [],
      physical: { modelType: "sensor", shape: "box", dimensionsMm: { width: 20, depth: 20, height: 5 }, color: "#112233", material: "unknown", connectors: [], features: [] },
    },
    exactIdentity: { manufacturer, model, variant: "Unknown", imageMatches: true },
    technicalDetails: [{ label: "Principle", value: "Optical sensing", sourceIndex: 0 }],
    engineering: engineering(),
    ...extra,
  };
}

/** Documented VCC/GND/OUT terminals citing source 0. */
export function documentedTerminals() {
  return [
    terminal("VCC", { number: 1, kind: "power", direction: "in", function: "Supply input", voltageNominal: 3.3, voltageMax: 5.5, electricalEvidence: documented(0), geometryEvidence: documented(0) }),
    terminal("GND", { number: 2, kind: "ground", direction: "in", function: "Ground", electricalEvidence: documented(0), geometryEvidence: documented(0) }),
    terminal("OUT", { number: 3, kind: "digital", direction: "out", function: "Digital output", voltageNominal: 3.3, electricalEvidence: documented(0), geometryEvidence: { status: "DERIVED", sourceIndex: 0 } }),
  ];
}

/** A Gemini API response carrying `value` as structured JSON text. */
export const geminiResponse = (value: unknown) => ({ text: JSON.stringify(value), candidates: [{ finishReason: "STOP" }] });

/** For tests that replace generateStructured: apply the validator as generateStructured does. */
export function unwrapChecked<T>(result: T | { checked: true; value: T | null; rejected: string[] }) {
  if (result && typeof result === "object" && (result as { checked?: unknown }).checked === true) {
    const value = (result as { value: T | null; rejected: string[] }).value;
    if (value === null) throw Object.assign(new Error(`validation failed: ${(result as { rejected: string[] }).rejected.join("; ")}`), { name: "AiSuggestionError", reason: "bad-response" });
    return value;
  }
  return result as T;
}
