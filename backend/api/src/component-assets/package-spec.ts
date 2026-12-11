/**
 * Standard package descriptions parsed from a package designation ("PDIP-8", "8-SOIC",
 * "R-PDIP-T8", "TO-92", "1x4 pin header"). These are generic package standards
 * (JEDEC / common connector pitches), never per-component data: they say how many
 * terminals a package has, how they are arranged and how they are numbered, so that a
 * ready-made package mesh can be checked and its leads numbered.
 */
export type PackageFamily = "DIP" | "SOIC" | "TSSOP" | "SOT23" | "TO92" | "HEADER" | "AXIAL";
export type Numbering =
  /** Two rows, pin 1 at one end of the first row, counter-clockwise seen from the top. */
  | "dual-row-ccw"
  /** One row, pin 1 at one end, ascending along the row. */
  | "single-row";

export interface PackageSpec {
  family: PackageFamily;
  /** Normalized designation, e.g. "PDIP-8". */
  designation: string;
  pins: number;
  pitchMm: number;
  rows: 1 | 2;
  /** Lead centre-to-centre distance between the rows (dual-row packages), nominal and allowed range. */
  rowSpacingMm: { nominal: number; min: number; max: number } | null;
  mounting: "tht" | "smd";
  numbering: Numbering;
  /** Body ranges from the package standard, when the standard defines them. */
  body: { length: [number, number] | null; width: [number, number] | null; seatedHeightMax: number | null };
  standard: string;
}

const range = (min: number, max: number): [number, number] => [min, max];
/** JEDEC MS-001 (300 mil PDIP) body length D by pin count. */
const MS001_LENGTH: Record<number, [number, number]> = {
  8: range(9.02, 10.16),
  14: range(18.67, 19.69),
  16: range(18.67, 19.69),
  18: range(22.35, 23.37),
  20: range(24.89, 26.92),
};
/** JEDEC MS-012 (narrow SOIC, 3.9 mm body) body length D by pin count. */
const MS012_LENGTH: Record<number, [number, number]> = { 8: range(4.8, 5.0), 14: range(8.55, 8.75), 16: range(9.8, 10.0) };
/** JEDEC MO-153 (4.4 mm TSSOP) body length D by pin count. */
const TSSOP_LENGTH: Record<number, [number, number]> = { 8: range(2.9, 3.1), 14: range(4.9, 5.1), 16: range(4.9, 5.1), 20: range(6.4, 6.6), 24: range(7.7, 7.9), 28: range(9.6, 9.8) };

/**
 * Parses a package designation. Returns null for anything that is not clearly one of
 * the supported standard packages: an unknown or ambiguous designation never selects a
 * ready-made asset.
 */
export function parsePackage(input: string | null | undefined): PackageSpec | null {
  if (!input) return null;
  const text = input.toUpperCase().replace(/[‐-―−]/g, "-").replace(/\s+/g, " ").trim();
  // A board, module, adapter or socket that merely carries a package is not that package.
  if (/\b(?:MODULE|BOARD|BREAKOUT|ADAPTER|SOCKET|CARRIER|SHIELD|KIT|PCB)\b/.test(text)) return null;
  const count = (pattern: RegExp) => {
    const match = pattern.exec(text);
    const value = Number(match?.[1] ?? match?.[2]);
    return Number.isInteger(value) && value > 0 ? value : null;
  };
  // Wide DIP (600 mil) and ceramic/SMD DIP variants are different packages.
  if (/(?:^|[^A-Z])(?:P|C|S)?DIP(?![A-Z])/.test(text) && !/\bSDIP|\bSKINNY\b/.test(text)) {
    const pins = count(/(?:P|C)?DIP[-\s]?T?(\d{1,2})\b/) ?? count(/\b(\d{1,2})[-\s]?(?:P|C)?DIP\b/) ?? count(/R-PDIP-T(\d{1,2})\b/);
    if (!pins || pins % 2 || pins < 4 || pins > 64) return null;
    const wide = /\b600\s?MIL\b|\bW(?:15\.24|600)\b|\bWIDE\b/.test(text);
    if (wide || /\bCDIP\b|\bCERDIP\b/.test(text)) return null;
    return {
      family: "DIP", designation: `PDIP-${pins}`, pins, pitchMm: 2.54, rows: 2,
      rowSpacingMm: { nominal: 7.62, min: 7.62, max: 8.26 }, mounting: "tht", numbering: "dual-row-ccw",
      body: { length: MS001_LENGTH[pins] ?? null, width: range(6.1, 7.11), seatedHeightMax: 5.33 }, standard: "JEDEC MS-001",
    };
  }
  if (/\bSOIC\b|\bSO-\d|\bSOP\b|\bR-PDSO-G\d/.test(text) && !/\bSSOP\b|\bTSSOP\b|\bMSOP\b|\bVSSOP\b|\bWIDE\b|\b7\.5\s?MM\b|\bSO-?\d+W\b/.test(text)) {
    const pins = count(/(?:SOIC|SO|SOP)[-\s]?(\d{1,2})\b/) ?? count(/\b(\d{1,2})[-\s]?(?:SOIC|SO|SOP)\b/) ?? count(/R-PDSO-G(\d{1,2})\b/);
    if (!pins || pins % 2 || pins < 8 || pins > 16) return null;
    return {
      family: "SOIC", designation: `SOIC-${pins}`, pins, pitchMm: 1.27, rows: 2,
      rowSpacingMm: { nominal: 5.4, min: 4.8, max: 6.2 }, mounting: "smd", numbering: "dual-row-ccw",
      body: { length: MS012_LENGTH[pins] ?? null, width: range(3.8, 4.0), seatedHeightMax: 1.75 }, standard: "JEDEC MS-012",
    };
  }
  if (/\bTSSOP\b/.test(text) && !/\bHTSSOP\b|\bEXPOSED\b|\bPOWERPAD\b/.test(text)) {
    const pins = count(/TSSOP[-\s]?(\d{1,2})\b/) ?? count(/\b(\d{1,2})[-\s]?TSSOP\b/);
    if (!pins || pins % 2 || pins < 8 || pins > 28) return null;
    return {
      family: "TSSOP", designation: `TSSOP-${pins}`, pins, pitchMm: 0.65, rows: 2,
      rowSpacingMm: { nominal: 5.8, min: 5.2, max: 6.6 }, mounting: "smd", numbering: "dual-row-ccw",
      body: { length: TSSOP_LENGTH[pins] ?? null, width: range(4.3, 4.5), seatedHeightMax: 1.2 }, standard: "JEDEC MO-153",
    };
  }
  if (/\bTO-?92\b/.test(text)) {
    if (/\bTO-?92-?(?:L|S|MOD|3L)\b|\bBENT\b|\bWIDE\b/.test(text)) return null;
    return {
      family: "TO92", designation: "TO-92", pins: 3, pitchMm: 1.27, rows: 1, rowSpacingMm: null, mounting: "tht",
      // The seated height depends on the lead standoff chosen at assembly, so it is not checked.
      numbering: "single-row", body: { length: range(4.3, 5.2), width: range(3.2, 4.2), seatedHeightMax: null }, standard: "JEDEC TO-226",
    };
  }
  const header = /\b(?:PIN\s?)?HEADER\b|\bPINHEADER\b/.test(text) ? /\b1\s?[X×]\s?(\d{1,2})\b|\b(\d{1,2})[-\s]?PIN\b/.exec(text) : null;
  if (header) {
    const pins = Number(header[1] ?? header[2]);
    if (!Number.isInteger(pins) || pins < 1 || pins > 40 || !/2[.,]54\s?MM|\b0?\.1\s?(?:IN|")/.test(text)) return null;
    return {
      family: "HEADER", designation: `PinHeader-1x${pins}-2.54mm`, pins, pitchMm: 2.54, rows: 1, rowSpacingMm: null,
      mounting: "tht", numbering: "single-row", body: { length: range(pins * 2.54 - 0.3, pins * 2.54 + 0.3), width: range(2.4, 2.6), seatedHeightMax: null }, standard: "2.54 mm pin header",
    };
  }
  return null;
}

/** True when an asset built for `asset` can represent the requested package `wanted`. */
export function samePackage(wanted: PackageSpec, asset: PackageSpec) {
  return (
    wanted.family === asset.family &&
    wanted.pins === asset.pins &&
    Math.abs(wanted.pitchMm - asset.pitchMm) < 0.01 &&
    wanted.rows === asset.rows &&
    wanted.mounting === asset.mounting &&
    (!wanted.rowSpacingMm || !asset.rowSpacingMm || Math.abs(wanted.rowSpacingMm.nominal - asset.rowSpacingMm.nominal) < 0.01)
  );
}
