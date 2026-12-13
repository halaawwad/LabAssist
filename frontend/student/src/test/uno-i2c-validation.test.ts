import { it, expect } from "vitest";
import { validate } from "../lib/lab/validate";
import { CATALOG_MAP } from "../lib/lab/catalog";
const pin = (id: string, name: string) => CATALOG_MAP[id]!.pins.findIndex((p) => p.name === name);
const parts = [
  { id: "u", type: "arduino-uno", x: 0, z: 0, rot: 0 as const },
  { id: "l", type: "lcd-i2c", x: 10, z: 0, rot: 0 as const },
];
const wire = (a: string, b: string) => ({
  id: a,
  from: { partId: "u", pin: pin("arduino-uno", a) },
  to: { partId: "l", pin: pin("lcd-i2c", b) },
  color: "#12a594",
});
it("recognizes UNO A4 SDA and A5 SCL without suppressing crossed-bus errors", () => {
  const correct = validate({ parts, wires: [wire("A4", "SDA"), wire("A5", "SCL")] });
  expect(correct.issues.filter((i) => i.message.includes("I2C pin"))).toEqual([]);
  const crossed = validate({ parts, wires: [wire("A4", "SCL"), wire("A5", "SDA")] });
  expect(crossed.issues.filter((i) => i.message.includes("SDA wired to SCL"))).toHaveLength(2);
});
it("continues warning on genuinely unrelated analog pins", () => {
  const result = validate({ parts, wires: [wire("A0", "SDA")] });
  expect(result.issues.some((i) => i.message.includes("I2C pin wired to non-I2C"))).toBe(true);
});
