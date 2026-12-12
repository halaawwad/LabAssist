/**
 * Fixture: a generated LM393P definition that uses the real curated PDIP-8 package model
 * (backend/api/assets/component-models). The pin names and functions are TEST
 * EXPECTATIONS taken from the TI datasheet (SLCS005, page 5), not production data.
 * `entry` is the manifest entry of the PDIP-8 asset; callers read it from disk.
 */
import type { PartDef } from "@/lib/lab/catalog";
import { NE555P } from "./generatedComponents";

export const LM393P_EXPECTED_PINS = ["1OUT", "1IN-", "1IN+", "GND", "2IN+", "2IN-", "2OUT", "VCC"];
const kindOf = (name: string) =>
  name === "GND"
    ? "ground"
    : name === "VCC"
      ? "power"
      : name.includes("OUT")
        ? "digital"
        : "analog";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function hybridDefinition(entry: any, id: string, documented: boolean): PartDef {
  const base = JSON.parse(JSON.stringify(NE555P));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const terminals = entry.terminals.map((mapped: any) => {
    const name = documented ? LM393P_EXPECTED_PINS[mapped.number - 1]! : `Pin ${mapped.number}`;
    return {
      id: `pin-${mapped.number}`,
      name,
      number: mapped.number,
      kind: documented ? kindOf(name) : null,
      direction: documented
        ? name.includes("OUT")
          ? "out"
          : name.includes("IN")
            ? "in"
            : null
        : null,
      function: documented ? `${name} (datasheet page 5)` : null,
      voltage: null,
      terminalType: "dip-lead",
      positionMm: mapped.positionMm,
      exit: mapped.exit,
      pitchMm: 2.54,
      featureId: null,
      geometryEvidence: { status: "DERIVED", sourceIndex: 0 },
      electricalEvidence: documented
        ? { status: "DOCUMENTED", sourceIndex: 0, pageNumber: 5 }
        : { status: "UNKNOWN", sourceIndex: null },
      wireable: documented,
    };
  });
  const { file: _file, ...license } = entry.license;
  base.id = id;
  base.name = "Texas Instruments LM393P";
  base.engineering = {
    ...base.engineering,
    identity: {
      ...base.engineering.identity,
      canonicalName: "Texas Instruments LM393P",
      modelNumber: "LM393P",
      packageType: "PDIP-8",
    },
    markings: [
      {
        text: "LM393P",
        surface: "top",
        positionMm: { x: 0, y: 4, z: 0 },
        heightMm: 1,
        color: "#e8e8e0",
        evidence: { status: "DOCUMENTED", sourceIndex: 0 },
      },
    ],
    terminals,
    asset: {
      contract: "labassist.component-asset/1",
      id: entry.id,
      uri: `/v1/catalog/assets/${entry.sha256}.glb`,
      sha256: entry.sha256,
      bytes: entry.bytes,
      format: "glb",
      fidelity: entry.fidelity,
      package: entry.package,
      source: entry.source,
      license,
      boundsMm: entry.boundsMm,
      measurements: entry.measurements,
      terminals: entry.terminals,
      mapping: {
        status: "MAPPED",
        methods: entry.mapping.methods,
        pinOneMarker: entry.mapping.pinOneMarker,
      },
    },
  };
  base.pins = documented
    ? // eslint-disable-next-line @typescript-eslint/no-explicit-any
      terminals.map((t: any) => ({
        name: t.name,
        kind: t.kind,
        dir: t.direction ?? "in",
        physicalNumber: t.number,
        functions: t.function,
      }))
    : [];
  return base as PartDef;
}
