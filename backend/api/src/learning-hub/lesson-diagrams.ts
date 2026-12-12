import type {
  LessonDiagram,
  LessonDiagramColor,
  LessonDiagramEdge,
  LessonDiagramKind,
  LessonDiagramNode,
  LessonWiringRow,
} from "../../../../shared/contracts/learning-hub";
import { guardFacts } from "./plan-rules";

export const DIAGRAM_KINDS: LessonDiagramKind[] = ["component", "pinout", "wiring", "block", "waveform", "concept"];
export const DIAGRAM_COLORS: LessonDiagramColor[] = ["red", "black", "yellow", "green", "blue", "orange", "white", "purple", "gray"];
const ROLES: LessonDiagramNode["role"][] = ["controller", "sensor", "actuator", "power", "module", "passive", "concept"];
const MAX = { diagrams: 4, nodes: 8, edges: 14, pins: 20, signals: 4, levels: 32, legend: 8, rows: 16 };

/** Physical pin designators (board/MCU pin numbers). Role names such as VCC, GND, SDA or DATA are not physical pins. */
const PHYSICAL_PIN = /\b(?:D\d{1,2}|A\d{1,2}|GPIO\s?\d{1,2}|IO\d{1,2}|GP\d{1,2}|P[A-H]\d{1,2}|P\d\.\d{1,2}|pin\s*#?\d{1,3})\b/gi;
export const PLACEHOLDER_PIN = "GPIO_x";
const URL = /\bhttps?:\/\/[^\s<>()"']+/gi;
const ID = /^[A-Za-z][A-Za-z0-9_-]{0,23}$/;

export type GroundingContext = {
  /** Every retrieved source id (citations to anything else are dropped). */
  sourceIds: Set<string>;
  /** All retrieved text: unit values not found here are masked. */
  sourceText: string;
  /** Text per verified wiring source (catalog guides and wiring evidence), keyed by source id. */
  verifiedText: Map<string, string>;
  /** URLs of retrieved sources; any other URL in model text is removed. */
  urls: Set<string>;
};

/** Strips control characters only: line breaks and indentation (code, Markdown) are kept. */
export const cleanText = (value: unknown, max: number) =>
  typeof value === "string" ? value.replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim().slice(0, max) : "";
/** Single-line labels for diagrams and tables. */
export const cleanLabel = (value: unknown, max: number) => cleanText(typeof value === "string" ? value.replace(/\s+/g, " ") : value, max);

/** Masks unsourced electrical values and drops URLs that are not a retrieved source (the model never supplies links). */
export function groundText(value: string, ctx: GroundingContext, short = false) {
  const unlinked = value.replace(URL, (u) => (ctx.urls.has(u.replace(/[.,;:]+$/, "")) ? u : "")).trim();
  const cleaned = guardFacts(unlinked, ctx.sourceText).cleaned;
  return short ? cleaned.replace(/\[value: check the datasheet\]/g, "(see datasheet)") : cleaned;
}

export const citations = (refs: unknown, ctx: GroundingContext, limit = 10) =>
  [...new Set((Array.isArray(refs) ? refs : []).filter((r): r is string => typeof r === "string" && ctx.sourceIds.has(r)))].slice(0, limit);

const physicalPins = (texts: string[]) => texts.flatMap((t) => t.match(PHYSICAL_PIN) ?? []);
const pinPattern = (pin: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}])${pin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s*").replace(/#/g, "#?")}(?![\\p{N}])`, "iu");
/**
 * Physical connections count as verified only when the item cites a verified wiring source and every physical pin
 * designator it uses appears in that source's text. Otherwise physical pins are replaced with a placeholder.
 */
export function pinEvidence(texts: string[], refs: string[], ctx: GroundingContext) {
  const verified = refs.filter((r) => ctx.verifiedText.has(r)).map((r) => ctx.verifiedText.get(r)!);
  const pins = physicalPins(texts);
  const ok = verified.length > 0 && pins.length > 0 && pins.every((p) => verified.some((text) => pinPattern(p).test(text)));
  return ok ? ("verified" as const) : ("illustrative" as const);
}
export const maskPhysical = (value: string) => value.replace(PHYSICAL_PIN, PLACEHOLDER_PIN);

const color = (value: unknown, fallback: LessonDiagramColor): LessonDiagramColor =>
  DIAGRAM_COLORS.includes(value as LessonDiagramColor) ? (value as LessonDiagramColor) : fallback;

/** Validates one structured diagram; returns null when it cannot be drawn meaningfully. */
export function validateDiagram(raw: unknown, ctx: GroundingContext): LessonDiagram | null {
  if (!raw || typeof raw !== "object") return null;
  const d = raw as Record<string, unknown>;
  const kind = d.kind as LessonDiagramKind;
  if (!DIAGRAM_KINDS.includes(kind)) return null;
  const label = (v: unknown, max: number) => groundText(cleanLabel(v, max), ctx, true);
  const sourceRefs = citations(d.sourceRefs, ctx, 6);

  const nodes: LessonDiagramNode[] = [];
  for (const n of (Array.isArray(d.nodes) ? d.nodes : []).slice(0, MAX.nodes) as Record<string, unknown>[]) {
    const id = cleanText(n?.id, 24);
    const text = label(n?.label, 40);
    if (!ID.test(id) || !text || nodes.some((x) => x.id === id)) continue;
    const pins: LessonDiagramNode["pins"] = [];
    for (const p of (Array.isArray(n.pins) ? n.pins : []).slice(0, MAX.pins) as Record<string, unknown>[]) {
      const pid = cleanText(p?.id, 24);
      const plabel = label(p?.label, 16);
      if (!ID.test(pid) || !plabel || pins.some((x) => x.id === pid)) continue;
      const fn = label(p?.function, 60);
      pins.push({ id: pid, label: plabel, ...(fn ? { function: fn } : {}) });
    }
    const sub = label(n.sublabel, 60);
    nodes.push({ id, label: text, ...(sub ? { sublabel: sub } : {}), role: ROLES.includes(n.role as LessonDiagramNode["role"]) ? (n.role as LessonDiagramNode["role"]) : "module", pins });
  }
  const resolves = (end: string) => {
    const [nodeId, pinId, extra] = end.split(".");
    const node = nodes.find((n) => n.id === nodeId);
    return !!node && extra === undefined && (pinId === undefined || node.pins.some((p) => p.id === pinId));
  };
  const edges: LessonDiagramEdge[] = [];
  for (const e of (Array.isArray(d.edges) ? d.edges : []).slice(0, MAX.edges * 2) as Record<string, unknown>[]) {
    const from = cleanText(e?.from, 50);
    const to = cleanText(e?.to, 50);
    if (!resolves(from) || !resolves(to) || from.split(".")[0] === to.split(".")[0] || edges.length >= MAX.edges) continue;
    const text = label(e.label, 30);
    edges.push({ from, to, ...(text ? { label: text } : {}), color: color(e.color, "gray"), style: e.style === "dashed" ? "dashed" : "solid", arrow: e.arrow !== false });
  }
  const signals = (Array.isArray(d.signals) ? d.signals : [])
    .slice(0, MAX.signals)
    .map((s: Record<string, unknown>) => ({
      label: label(s?.label, 20),
      levels: (Array.isArray(s?.levels) ? s.levels : []).slice(0, MAX.levels).map((v) => (Number(v) > 0 ? 1 : 0)),
    }))
    .filter((s) => s.label && s.levels.length >= 2);

  if (kind === "waveform" ? !signals.length : !nodes.length) return null;
  if (["wiring", "block", "concept"].includes(kind) && !edges.length) return null;
  if (kind === "pinout" && !nodes.some((n) => n.pins.length)) return null;

  const usedColors = new Set(edges.map((e) => e.color));
  const legend = (Array.isArray(d.legend) ? d.legend : [])
    .slice(0, MAX.legend)
    .map((l: Record<string, unknown>) => ({ color: color(l?.color, "gray"), label: label(l?.label, 40) }))
    .filter((l, i, all) => l.label && (kind === "waveform" || usedColors.has(l.color)) && all.findIndex((x) => x.color === l.color) === i);

  const physicalTexts = [...nodes.flatMap((n) => n.pins.map((p) => p.label)), ...edges.map((e) => e.label ?? "")];
  const evidence = ["wiring", "pinout"].includes(kind) ? pinEvidence(physicalTexts, sourceRefs, ctx) : "illustrative";
  if (evidence === "illustrative") {
    for (const n of nodes) n.pins = n.pins.map((p) => ({ ...p, label: maskPhysical(p.label) }));
    for (const e of edges) if (e.label) e.label = maskPhysical(e.label);
  }
  return {
    kind,
    title: label(d.title, 100) || "Illustration",
    caption: label(d.caption, 300),
    evidence,
    nodes: kind === "waveform" ? [] : nodes,
    edges: kind === "waveform" ? [] : edges,
    signals: kind === "waveform" ? signals : [],
    legend,
    sourceRefs,
  };
}

export const validateDiagrams = (raw: unknown, ctx: GroundingContext) =>
  (Array.isArray(raw) ? raw : [])
    .slice(0, MAX.diagrams * 2)
    .map((d) => validateDiagram(d, ctx))
    .filter((d): d is LessonDiagram => d !== null)
    .slice(0, MAX.diagrams);

/** Wiring table: verified only under the same rule as wiring diagrams; otherwise physical pins become placeholders. */
export function validateWiring(raw: unknown, ctx: GroundingContext) {
  if (!raw || typeof raw !== "object") return null;
  const w = raw as Record<string, unknown>;
  const sourceRefs = citations(w.sourceRefs, ctx, 6);
  const rows: LessonWiringRow[] = (Array.isArray(w.rows) ? w.rows : [])
    .slice(0, MAX.rows)
    .map((r: Record<string, unknown>) => ({
      from: groundText(cleanLabel(r?.from, 60), ctx, true),
      to: groundText(cleanLabel(r?.to, 60), ctx, true),
      wire: DIAGRAM_COLORS.includes(r?.wire as LessonDiagramColor) ? (r.wire as LessonDiagramColor) : null,
      note: groundText(cleanLabel(r?.note, 200), ctx, true),
    }))
    .filter((r) => r.from && r.to);
  if (!rows.length) return null;
  const evidence = pinEvidence(rows.flatMap((r) => [r.from, r.to]), sourceRefs, ctx);
  return {
    evidence,
    rows: evidence === "verified" ? rows : rows.map((r) => ({ ...r, from: maskPhysical(r.from), to: maskPhysical(r.to) })),
    sourceRefs,
  };
}

/** Deterministic conceptual map used only when none of the model's diagrams survives validation. */
export function fallbackDiagram(title: string, headings: string[]): LessonDiagram {
  const short = (v: string) => (v.length > 40 ? v.slice(0, 39) + "…" : v);
  const parts = headings.filter(Boolean).slice(0, 4);
  return {
    kind: "concept",
    title: short(title),
    caption: "",
    evidence: "illustrative",
    nodes: [{ id: "topic", label: short(title), role: "concept", pins: [] }, ...parts.map((h, i) => ({ id: `s${i + 1}`, label: short(h), role: "concept" as const, pins: [] }))],
    edges: parts.map((_, i) => ({ from: "topic", to: `s${i + 1}`, color: "gray" as const, style: "solid" as const, arrow: true })),
    signals: [],
    legend: [],
    sourceRefs: [],
  };
}
