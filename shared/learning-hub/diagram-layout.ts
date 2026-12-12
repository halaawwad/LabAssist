import type {
  LessonDiagram,
  LessonDiagramColor,
  LessonDiagramNode,
} from "../contracts/learning-hub";

/**
 * Platform-neutral layout of a stored lesson diagram into SVG primitives. Web renders them with DOM <svg>,
 * mobile with react-native-svg, so both show the same picture. Broken references are skipped, never drawn.
 */
export type DiagramPrimitive =
  | {
      t: "rect";
      x: number;
      y: number;
      w: number;
      h: number;
      fill: string;
      stroke: string;
      rx: number;
      dash?: string;
    }
  | { t: "path"; d: string; stroke: string; width: number; dash?: string; fill?: string }
  | { t: "arrow"; x: number; y: number; angle: number; fill: string }
  | { t: "circle"; cx: number; cy: number; r: number; fill: string; stroke: string }
  | {
      t: "text";
      x: number;
      y: number;
      text: string;
      size: number;
      anchor: "start" | "middle" | "end";
      fill: string;
      bold?: boolean;
    };
export type DiagramLayout = { width: number; height: number; items: DiagramPrimitive[] };

export const WIRE_HEX: Record<LessonDiagramColor, string> = {
  red: "#d93f3f",
  black: "#262626",
  yellow: "#d6a91a",
  green: "#3f8f4f",
  blue: "#3c6fd1",
  orange: "#e07b25",
  white: "#bdbdbd",
  purple: "#8a4fc4",
  gray: "#7a7a7a",
};
const ROLE_FILL: Record<LessonDiagramNode["role"], string> = {
  controller: "#e6eedf",
  sensor: "#e2edf7",
  actuator: "#fbeadb",
  power: "#fbe3e3",
  module: "#eef1e6",
  passive: "#f2efe8",
  concept: "#f5f2ea",
};
const INK = "#1f2937";
const MUTED = "#6b7280";
const STROKE = "#526443";
const PIN_GAP = 18;
const FONT = 11;
const textWidth = (text: string, size = FONT) => Math.ceil(text.length * size * 0.58);
const nodeOf = (end: string) => end.split(".")[0] ?? "";
const pinOf = (end: string) => end.split(".")[1];
const SIGNAL_COLORS: LessonDiagramColor[] = ["blue", "green", "orange", "purple"];
const clip = (text: string, max: number) =>
  text.length > max ? text.slice(0, max - 1) + "…" : text;

type Box = {
  node: LessonDiagramNode;
  x: number;
  y: number;
  w: number;
  h: number;
  side: "left" | "right" | "both";
};

function legendItems(d: LessonDiagram, top: number, width: number, items: DiagramPrimitive[]) {
  let x = 12,
    y = top;
  for (const l of d.legend) {
    const w = 34 + textWidth(l.label);
    if (x + w > width - 8) {
      x = 12;
      y += 18;
    }
    items.push({ t: "path", d: `M${x} ${y} H${x + 22}`, stroke: WIRE_HEX[l.color], width: 4 });
    items.push({
      t: "text",
      x: x + 28,
      y: y + 4,
      text: l.label,
      size: FONT,
      anchor: "start",
      fill: INK,
    });
    x += w + 12;
  }
  return d.legend.length ? y + 14 : top - 8;
}

function waveform(d: LessonDiagram): DiagramLayout {
  const items: DiagramPrimitive[] = [];
  const labelW = Math.max(40, ...d.signals.map((s) => textWidth(s.label))) + 16;
  const steps = Math.max(...d.signals.map((s) => s.levels.length));
  const step = Math.max(14, Math.min(28, Math.floor(420 / steps)));
  const width = labelW + steps * step + 16;
  const row = 44;
  for (let i = 0; i <= steps; i++) {
    const x = labelW + i * step;
    items.push({
      t: "path",
      d: `M${x} 8 V${8 + d.signals.length * row}`,
      stroke: "#e5e7eb",
      width: 1,
      dash: "2 3",
    });
  }
  d.signals.forEach((s, r) => {
    const high = 16 + r * row,
      low = high + 20;
    items.push({
      t: "text",
      x: labelW - 8,
      y: low - 6,
      text: clip(s.label, 20),
      size: FONT,
      anchor: "end",
      fill: INK,
      bold: true,
    });
    let path = "";
    s.levels.forEach((v, i) => {
      const x = labelW + i * step;
      const y = v ? high : low;
      path += i === 0 ? `M${x} ${y}` : ` V${y}`;
      path += ` H${x + step}`;
    });
    items.push({
      t: "path",
      d: path,
      stroke: WIRE_HEX[d.legend[r]?.color ?? SIGNAL_COLORS[r % 4] ?? "blue"],
      width: 2,
    });
  });
  const height = legendItems(d, 16 + d.signals.length * row, width, items) + 8;
  return { width, height, items };
}

/** Longest-path layers for block and concept diagrams (cycle-safe). */
function layers(d: LessonDiagram) {
  const ids = d.nodes.map((n) => n.id);
  const layer = new Map(ids.map((id) => [id, 0]));
  for (let pass = 0; pass < ids.length; pass++)
    for (const e of d.edges) {
      const a = nodeOf(e.from),
        b = nodeOf(e.to);
      if (
        layer.has(a) &&
        layer.has(b) &&
        layer.get(b)! <= layer.get(a)! &&
        layer.get(a)! < ids.length - 1
      )
        layer.set(b, layer.get(a)! + 1);
    }
  return layer;
}

function flow(d: LessonDiagram): DiagramLayout {
  const items: DiagramPrimitive[] = [];
  const layer = layers(d);
  const columns: LessonDiagramNode[][] = [];
  for (const n of d.nodes) (columns[layer.get(n.id)!] ??= []).push(n);
  const cols = columns.filter(Boolean);
  const boxW = Math.min(
    170,
    Math.max(96, ...d.nodes.map((n) => textWidth(clip(n.label, 26), 12) + 20)),
  );
  const boxH = 46,
    gapX = 64,
    gapY = 22;
  const tallest = Math.max(...cols.map((c) => c.length));
  const boxes = new Map<string, Box>();
  cols.forEach((col, c) => {
    const offset = ((tallest - col.length) * (boxH + gapY)) / 2;
    col.forEach((n, r) =>
      boxes.set(n.id, {
        node: n,
        x: 16 + c * (boxW + gapX),
        y: 16 + offset + r * (boxH + gapY),
        w: boxW,
        h: boxH,
        side: "both",
      }),
    );
  });
  const width = 32 + cols.length * boxW + (cols.length - 1) * gapX;
  for (const e of d.edges) {
    const a = boxes.get(nodeOf(e.from)),
      b = boxes.get(nodeOf(e.to));
    if (!a || !b) continue;
    const forward = b.x > a.x;
    const x1 = forward ? a.x + a.w : a.x + a.w / 2,
      y1 = forward ? a.y + a.h / 2 : a.y + a.h;
    const x2 = forward ? b.x : b.x + b.w / 2,
      y2 = forward ? b.y + b.h / 2 : b.y;
    const mx = (x1 + x2) / 2;
    const path = forward
      ? `M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`
      : `M${x1} ${y1} L${x2} ${y2}`;
    items.push({
      t: "path",
      d: path,
      stroke: WIRE_HEX[e.color],
      width: 2,
      ...(e.style === "dashed" ? { dash: "5 4" } : {}),
    });
    if (e.arrow)
      items.push({
        t: "arrow",
        x: x2,
        y: y2,
        angle: forward ? 0 : Math.atan2(y2 - y1, x2 - x1),
        fill: WIRE_HEX[e.color],
      });
    if (e.label)
      items.push({
        t: "text",
        x: mx,
        y: (y1 + y2) / 2 - 5,
        text: clip(e.label, 24),
        size: 10,
        anchor: "middle",
        fill: MUTED,
      });
  }
  for (const b of boxes.values()) nodeBox(b, items);
  const bottom = Math.max(...[...boxes.values()].map((b) => b.y + b.h)) + 22;
  return { width, height: legendItems(d, bottom, width, items) + 8, items };
}

function nodeBox(b: Box, items: DiagramPrimitive[]) {
  items.push({
    t: "rect",
    x: b.x,
    y: b.y,
    w: b.w,
    h: b.h,
    fill: ROLE_FILL[b.node.role],
    stroke: STROKE,
    rx: b.node.role === "concept" ? 14 : 6,
  });
  items.push({
    t: "text",
    x: b.x + b.w / 2,
    y: b.y + 18,
    text: clip(b.node.label, 26),
    size: 12,
    anchor: "middle",
    fill: INK,
    bold: true,
  });
  if (b.node.sublabel)
    items.push({
      t: "text",
      x: b.x + b.w / 2,
      y: b.y + 32,
      text: clip(b.node.sublabel, 30),
      size: 10,
      anchor: "middle",
      fill: MUTED,
    });
}

/** Wiring, pinout and component diagrams: parts as boxes with labelled pins, wires routed between pins. */
function wired(d: LessonDiagram): DiagramLayout {
  const items: DiagramPrimitive[] = [];
  const single = d.nodes.length === 1;
  const left = single
    ? d.nodes
    : d.nodes.filter(
        (n, i) =>
          n.role === "controller" ||
          n.role === "power" ||
          (i === 0 && !d.nodes.some((x) => x.role === "controller")),
      );
  const right = single ? [] : d.nodes.filter((n) => !left.includes(n));
  const pinsOf = (n: LessonDiagramNode, side: Box["side"]) =>
    side === "both" ? Math.ceil(n.pins.length / 2) : n.pins.length;
  const boxW = (n: LessonDiagramNode) =>
    Math.min(
      190,
      Math.max(
        110,
        textWidth(clip(n.label, 26), 12) + 24,
        ...n.pins.map((p) => textWidth(p.label) * 2 + 24),
      ),
    );
  const fnW =
    d.kind === "pinout"
      ? Math.min(
          180,
          Math.max(
            0,
            ...d.nodes.flatMap((n) => n.pins.map((p) => textWidth(clip(p.function ?? "", 30), 10))),
          ),
        ) + 14
      : 0;
  const leftX = 16 + fnW;
  const leftW = Math.max(0, ...left.map(boxW));
  const rightX = leftX + leftW + 150;
  const boxes = new Map<string, Box>();
  const stack = (nodes: LessonDiagramNode[], x: number, side: Box["side"]) => {
    let y = 40;
    for (const n of nodes) {
      const h = Math.max(48, 36 + pinsOf(n, side) * PIN_GAP);
      boxes.set(n.id, {
        node: n,
        x,
        y,
        w: side === "both" ? boxW(n) : side === "right" ? leftW : boxW(n),
        h,
        side,
      });
      y += h + 26;
    }
    return y;
  };
  const bottomL = stack(left, leftX, single ? "both" : "right");
  const bottomR = stack(right, rightX, "left");
  const rightEdge = Math.max(...[...boxes.values()].map((b) => b.x + b.w));
  const width = rightEdge + 16 + fnW;

  const anchor = (end: string, toward: number) => {
    const id = nodeOf(end),
      pin = pinOf(end);
    const b = boxes.get(id);
    if (!b) return null;
    const i = pin ? b.node.pins.findIndex((p) => p.id === pin) : -1;
    if (i < 0) return { x: toward > b.x + b.w / 2 ? b.x + b.w : b.x, y: b.y + b.h / 2, b };
    const half = Math.ceil(b.node.pins.length / 2);
    const onRight = b.side === "right" || (b.side === "both" && i >= half);
    const row = b.side === "both" && i >= half ? i - half : i;
    return { x: onRight ? b.x + b.w : b.x, y: b.y + 36 + row * PIN_GAP, b };
  };
  d.edges.forEach((e, k) => {
    const bTo = boxes.get(nodeOf(e.to));
    const bFrom = boxes.get(nodeOf(e.from));
    if (!bTo || !bFrom) return;
    const a = anchor(e.from, bTo.x + bTo.w / 2),
      b = anchor(e.to, bFrom.x + bFrom.w / 2);
    if (!a || !b) return;
    const sameColumn = a.b.x === b.b.x;
    const lane = sameColumn
      ? Math.max(a.x, b.x) + 24 + (k % 5) * 10
      : (a.x + b.x) / 2 + ((k % 5) - 2) * 9;
    const path = `M${a.x} ${a.y} H${lane} V${b.y} H${b.x}`;
    items.push({
      t: "path",
      d: path,
      stroke: WIRE_HEX[e.color],
      width: 2.5,
      ...(e.style === "dashed" ? { dash: "6 4" } : {}),
    });
    items.push({
      t: "circle",
      cx: a.x,
      cy: a.y,
      r: 3,
      fill: WIRE_HEX[e.color],
      stroke: WIRE_HEX[e.color],
    });
    if (e.arrow)
      items.push({
        t: "arrow",
        x: b.x,
        y: b.y,
        angle: b.x >= lane ? 0 : Math.PI,
        fill: WIRE_HEX[e.color],
      });
    else
      items.push({
        t: "circle",
        cx: b.x,
        cy: b.y,
        r: 3,
        fill: WIRE_HEX[e.color],
        stroke: WIRE_HEX[e.color],
      });
    if (e.label)
      items.push({
        t: "text",
        x: lane + 4,
        y: (a.y + b.y) / 2 + (a.y === b.y ? -6 : 3),
        text: clip(e.label, 22),
        size: 10,
        anchor: "start",
        fill: MUTED,
      });
  });
  for (const b of boxes.values()) {
    items.push({
      t: "rect",
      x: b.x,
      y: b.y,
      w: b.w,
      h: b.h,
      fill: ROLE_FILL[b.node.role],
      stroke: STROKE,
      rx: 6,
    });
    items.push({
      t: "text",
      x: b.x + b.w / 2,
      y: b.y + 16,
      text: clip(b.node.label, 26),
      size: 12,
      anchor: "middle",
      fill: INK,
      bold: true,
    });
    if (b.node.sublabel)
      items.push({
        t: "text",
        x: b.x + b.w / 2,
        y: b.y + 28,
        text: clip(b.node.sublabel, 30),
        size: 9,
        anchor: "middle",
        fill: MUTED,
      });
    const half = Math.ceil(b.node.pins.length / 2);
    b.node.pins.forEach((p, i) => {
      const onRight = b.side === "right" || (b.side === "both" && i >= half);
      const row = b.side === "both" && i >= half ? i - half : i;
      const y = b.y + 36 + row * PIN_GAP;
      const x = onRight ? b.x + b.w : b.x;
      items.push({
        t: "rect",
        x: x - 4,
        y: y - 4,
        w: 8,
        h: 8,
        fill: "#d4af37",
        stroke: "#8a6d1d",
        rx: 1,
      });
      items.push({
        t: "text",
        x: onRight ? x - 8 : x + 8,
        y: y + 4,
        text: clip(p.label, 12),
        size: 10,
        anchor: onRight ? "end" : "start",
        fill: INK,
      });
      if (d.kind === "pinout" && p.function)
        items.push({
          t: "text",
          x: onRight ? x + 10 : x - 10,
          y: y + 4,
          text: clip(p.function, 30),
          size: 10,
          anchor: onRight ? "start" : "end",
          fill: MUTED,
        });
    });
  }
  const bottom = Math.max(bottomL, bottomR) + 4;
  return { width, height: legendItems(d, bottom, width, items) + 8, items };
}

export function layoutDiagram(d: LessonDiagram): DiagramLayout {
  if (d.kind === "waveform")
    return d.signals.length ? waveform(d) : { width: 200, height: 40, items: [] };
  if (!d.nodes.length) return { width: 200, height: 40, items: [] };
  const hasPins = d.nodes.some((n) => n.pins.length);
  return d.kind === "wiring" ||
    d.kind === "pinout" ||
    (d.kind === "component" && hasPins) ||
    hasPins
    ? wired(d)
    : flow(d);
}

/** Text alternative for screen readers and for the "connections" list under a diagram. */
export function describeDiagram(d: LessonDiagram) {
  const name = (end: string) => {
    const id = nodeOf(end),
      pin = pinOf(end);
    const n = d.nodes.find((x) => x.id === id);
    const p = n?.pins.find((x) => x.id === pin);
    return `${n?.label ?? id}${p ? ` ${p.label}` : ""}`;
  };
  if (d.kind === "waveform") return d.signals.map((s) => `${s.label}: ${s.levels.join("")}`);
  return d.edges.map((e) => `${name(e.from)} → ${name(e.to)}${e.label ? ` (${e.label})` : ""}`);
}
