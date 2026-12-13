// Preserve LabAssist's electrical anchors while reusing complete board construction.
import * as THREE from "three";
import { Board as ReferenceBoard } from "./core/board.js";
import { header } from "./core/parts-ic.js";
export function compatibleHeader(raw, b, o = {}) {
  if (o.type === "female" || o.type === "maleDown") return new THREE.Group();
  return raw(b, o);
}
export class Board extends ReferenceBoard {
  constructor(o) {
    super(o);
    this.catalogAnchors = o.anchors;
  }
  text(str, x, y, o = {}) {
    // Replace obsolete edge labels from the reference variant with our own pin names.
    if (
      this.catalogAnchors &&
      !this.paintingAnchors &&
      (x < 9 || x > this.w - 9 || y < 5 || y > this.h - 5) &&
      /^(?:[~]?D?\d+|A\d+|GND|3V3|3\.3V|5V|VIN|Vin|VCC|EN|RX.?\d*|TX.?\d*|RST|RESET|AREF|IOREF|NC|VP|VN|CLK|CMD|SD[0123])$/.test(
        String(str),
      )
    )
      return this;
    return super.text(str, x, y, o);
  }
  finish() {
    const anchors = this.catalogAnchors ?? [];
    this.paintingAnchors = true;
    const remaining = new Set(anchors);
    const banks = [];
    for (const axis of ["y", "x"]) {
      const rows = new Map();
      for (const a of remaining) {
        const key = Math.round(a[axis] * 100) / 100;
        if (!rows.has(key)) rows.set(key, []);
        rows.get(key).push(a);
      }
      for (const row of rows.values()) {
        if (row.length < 3) continue;
        const other = axis === "x" ? "y" : "x";
        row.sort((a, b) => a[other] - b[other]);
        // A mechanical gap separates adjacent socket banks.
        let bank = [];
        const pitch = Math.min(
          ...row
            .slice(1)
            .map((p, i) => p[other] - row[i][other])
            .filter((d) => d > 0.01),
        );
        for (const a of row) {
          if (bank.length && a[other] - bank[bank.length - 1][other] > pitch * 1.6) {
            banks.push({ bank, axis });
            bank = [];
          }
          bank.push(a);
          remaining.delete(a);
        }
        if (bank.length) banks.push({ bank, axis });
      }
    }
    for (const a of remaining) banks.push({ bank: [a], axis: "y" });
    for (const { bank, axis } of banks) {
      const first = bank[0],
        last = bank[bank.length - 1],
        other = axis === "x" ? "y" : "x";
      const pitch = bank.length > 1 ? (last[other] - first[other]) / (bank.length - 1) : 2.54;
      const type = first.female ? "female" : first.maleUp ? "male" : "maleDown";
      header(this, {
        x: (first.x + last.x) / 2,
        y: (first.y + last.y) / 2,
        nx: bank.length,
        pitch,
        type,
        rot: axis === "x" ? 90 : 0,
        pin1: false,
      });
      for (const a of bank) {
        const label = a.name.replace(/GND[12]/, "GND");
        const inward = a.y > this.h / 2 ? -1 : 1;
        super.text(label, a.x, a.y + inward * 1.6, {
          size: 0.68,
          rot: 90,
          align: inward > 0 ? "left" : "right",
        });
      }
    }
    return super.finish();
  }
}
