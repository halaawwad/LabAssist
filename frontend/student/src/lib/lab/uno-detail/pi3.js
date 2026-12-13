// Pi 3 B+ variant retained from LabAssist. Reuses the supplied detail templates, not the Pi 4 port layout.
// Small passive placements and routes are illustrative, not a PCB manufacturing/netlist source.
import * as THREE from "three";
import { Board } from "./compat-board.js";
import { Builder, M } from "./core/builder.js";
import { bga, qfn, sot23, cap, res, inductor, led, header } from "./core/parts-ic.js";
import { usbA, rj45, usbMicro, audioJack, fpc, microSD, shieldCan } from "./core/parts-conn.js";
function hdmi(b, x, y) {
  const B = new Builder(),
    shape = new THREE.Shape();
  [
    [-7, 0],
    [-7, 4.6],
    [-5.7, 5.8],
    [5.7, 5.8],
    [7, 4.6],
    [7, 0],
  ].forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
  shape.closePath();
  const hole = new THREE.Path();
  [
    [-6.55, 0.45],
    [6.55, 0.45],
    [6.55, 4.3],
    [5.5, 5.35],
    [-5.5, 5.35],
    [-6.55, 4.3],
  ].forEach(([x, y], i) => (i ? hole.lineTo(x, y) : hole.moveTo(x, y)));
  hole.closePath();
  shape.holes.push(hole);
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 13.8, bevelEnabled: false });
  geometry.rotateY(Math.PI / 2);
  B.geo(geometry, M.steel);
  B.box(0.3, 12, 4.6, M.cavity, 12.8, 0, 0.4);
  B.box(7.5, 10.8, 0.65, M.black, 7, 0, 1.7);
  for (let i = 0; i < 19; i++) B.box(4, 0.22, 0.1, M.gold, 5, -4.8 + i * 0.53, 2.36);
  for (const sy of [-7.2, 7.2]) B.box(3.2, 1.1, 0.5, M.solder, 10, sy, -0.1);
  b.place(B.build("full-size-hdmi"), x, y, 90);
}
export function buildPi3Detail(anchors) {
  const b = new Board({
    w: 85,
    h: 56,
    t: 1.6,
    r: 3,
    theme: "green",
    finish: "gold",
    anchors,
    holes: [
      { x: 4.5, y: 4.6, d: 2.8, ring: 6.2 },
      { x: 4.5, y: 51.4, d: 2.8, ring: 6.2 },
      { x: 72.1, y: 4.6, d: 2.8, ring: 6.2 },
      { x: 72.1, y: 51.4, d: 2.8, ring: 6.2 },
    ],
  });
  const keep = [];
  const zone = (x, y, w, h) =>
    keep.push([x - w / 2 - 0.7, y - h / 2 - 0.7, x + w / 2 + 0.7, y + h / 2 + 0.7]);
  const part = (fn, o, w, h) => {
    fn(b, o);
    zone(o.x, o.y, w, h);
  };
  part(
    shieldCan,
    { x: 8.5, y: 23.6, w: 14, l: 16.8, h: 1.7, text: ["WIRELESS", "2.4 / 5 GHz"] },
    17,
    15,
  );
  part(
    bga,
    { x: 30.1, y: 28.4, body: 13.6, pitch: 0.8, h: 1.2, lid: true, text: ["BCM2837B0"] },
    15,
    15,
  );
  part(qfn, { x: 70.5, y: 29, size: 8.2, pins: 14, pitch: 0.5, text: ["USB / LAN"] }, 10.2, 10.2);
  part(qfn, { x: 66.5, y: 15, size: 6.2, pins: 10, pitch: 0.5, text: [] }, 8.2, 8.2);
  part(usbA, { x: 88, y: 9, rot: 180, stack: 2 }, 21, 15);
  part(usbA, { x: 88, y: 25, rot: 180, stack: 2 }, 21, 15);
  part(rj45, { x: 89, y: 42.4, rot: 180 }, 22, 17);
  part(usbMicro, { x: 15.3, y: -0.5, rot: 90 }, 10, 9);
  hdmi(b, 32.7, -0.7);
  zone(32.7, 5.7, 16, 14);
  part(audioJack, { x: 57, y: -0.5, rot: 90 }, 14, 10);
  part(fpc, { x: 18.5, y: 42, n: 15, rot: 90 }, 5, 19);
  part(fpc, { x: 50.9, y: 13, n: 15, rot: 90 }, 5, 19);
  part(microSD, { x: 1, y: 20, rot: 0, side: "bottom" }, 14, 15);
  bga(b, { x: 30.1, y: 28.4, body: 11, pitch: 0.8, h: 1.0, side: "bottom", text: ["SDRAM"] });
  for (const a of anchors) zone(a.x, a.y, 2.6, 2.6);
  for (const h of b.holes) zone(h.x, h.y, 6, 6);
  const free = (x, y, w = 2.1, h = 1.3) =>
    x > 3 &&
    x < 82 &&
    y > 3 &&
    y < 53 &&
    !keep.some(
      ([x0, y0, x1, y1]) => x + w / 2 > x0 && x - w / 2 < x1 && y + h / 2 > y0 && y - h / 2 < y1,
    );
  let index = 0;
  for (let y = 3.8; y < 52; y += 2.25)
    for (let x = 3.8; x < 81; x += 2.45) {
      if (!free(x, y)) continue;
      const passive = index % 4 === 0 ? res : cap;
      passive(b, { x, y, size: "0603", text: "" });
      // A visible solder-mask route under each footprint, intentionally not electrical connectivity.
      const shift = (index % 3) * 0.36;
      b.trace(
        [
          [x - 0.9, y],
          [x - 1.35, y],
          [x - 1.7, y + 0.35],
          [x - 1.7, y + 1.25 + shift],
        ],
        { w: 0.17 },
      );
      b.via(x - 1.7, y + 1.25 + shift, { d: 0.42 });
      if (index % 3 === 0)
        b.trace(
          [
            [x + 0.9, y],
            [x + 1.25, y],
            [x + 1.65, y - 0.4],
          ],
          { w: 0.2, side: "bottom" },
        );
      zone(x, y, 1.4, 0.8);
      index++;
      if (index >= 115) break;
    }
  for (const [x, y] of [
    [21, 7.5],
    [44, 47.5],
    [60.5, 40.5],
  ])
    if (free(x, y, 3, 3)) inductor(b, { x, y, size: 3, h: 1.8, text: "" });
  led(b, { x: 8, y: 7, color: "#19d34d", on: true });
  led(b, { x: 8, y: 10, color: "#ff5735" });
  b.text("Raspberry Pi 3 Model B+", 42.5, 48, { size: 1.1, weight: 700 });
  b.text("HDMI", 32.7, 13.7, { size: 0.8 });
  b.text("POWER", 15.3, 10, { size: 0.7 });
  b.text("CAMERA", 50.9, 24, { size: 0.7 });
  for (const a of anchors.slice(0, 20))
    b.trace(
      [
        [a.x, a.y],
        [a.x, a.y - 2.7],
        [a.x - 2, a.y - 4.7],
      ],
      { w: 0.19, side: "bottom" },
    );
  b.text("Raspberry Pi 3 B+", 42.5, 45, { side: "bottom", size: 2.2, rot: 180 });
  return b.finish();
}
