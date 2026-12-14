// Adapted from the Uno source supplied by the user; LabAssist retains its catalog anchors.
import { Board } from "./core/board.js";
import {
  qfn,
  dip,
  sot223,
  led,
  crystalHC49,
  resonator,
  capElec,
  button,
  header,
  passives,
} from "./core/parts-ic.js";
import { usbB, barrelJack } from "./core/parts-conn.js";

const P = 2.54;
const TOP_Y = 50.8,
  BOT_Y = 2.54; // female header rows
const DIP_X0 = 30.48,
  DIP_YB = 11.43,
  DIP_YT = 19.05; // ATmega328P-PU: 14 pins per row, rows 7.62 mm apart
const dipX = (i) => DIP_X0 + i * P;

export function buildUnoDetail(anchors) {
  const opts = {};
  const b = new Board({
    w: 68.58,
    h: 53.34,
    t: 1.6,
    theme: "teal",
    finish: "tin",
    quality: opts.quality ?? 1,
    outline: [
      [0, 0],
      [66.04, 0],
      [66.04, 2.54],
      [68.58, 5.08],
      [68.58, 37.846],
      [66.04, 40.386],
      [66.04, 51.816],
      [64.516, 53.34],
      [0, 53.34],
    ],
    holes: [
      { x: 13.97, y: 2.54, d: 3.2 },
      { x: 66.04, y: 7.62, d: 3.2 },
      { x: 66.04, y: 35.56, d: 3.2 },
      { x: 15.24, y: 50.8, d: 3.2 },
    ],
  });
  const BOT = { side: "bottom" };
  const T = (pts, w = 0.25) => b.trace(pts, { w });
  const TB = (pts, w = 0.25) => b.trace(pts, { w, side: "bottom" });

  // ───────── female headers: 3D, silkscreen labels, pins ─────────
  for (const indices of [
    [0, 1, 2, 3, 4, 5, 6],
    [7, 8, 9, 10, 11, 12, 13],
    [14, 15, 16, 17, 18, 19],
    [20, 21, 22, 23, 24, 25, 26],
  ]) {
    const pts = indices.map((i) => anchors[i]);
    const first = pts[0],
      last = pts[pts.length - 1];
    header(b, {
      x: (first.x + last.x) / 2,
      y: first.y,
      nx: pts.length,
      pitch: (last.x - first.x) / (pts.length - 1),
      type: "female",
      pin1: false,
    });
    pts.forEach((p) =>
      b.text(p.name.replace(/GND[12]/, "GND"), p.x, p.y > 25 ? p.y - 2 : p.y + 2, {
        size: 0.8,
        rot: 90,
        align: p.y > 25 ? "right" : "left",
      }),
    );
  }
  const bracket = (x1, x2, y, dy) =>
    b.line(
      [
        [x1, y + dy],
        [x1, y],
        [x2, y],
        [x2, y + dy],
      ],
      { w: 0.18 },
    );
  bracket(27.6, 64.5, 45.35, 0.6);
  b.text("DIGITAL (PWM~)", 50.6, 44.2, { size: 1.15, weight: 700 });
  b.text("MADE IN ITALY", 38.0, 44.15, { size: 0.8 });
  bracket(29.4, 46.8, 8.4, -0.55);
  b.text("POWER", 38.1, 9.3, { size: 0.9, weight: 700 });
  bracket(49.9, 64.4, 8.4, -0.55);
  b.text("ANALOG IN", 57.15, 9.3, { size: 0.9, weight: 700 });

  // ───────── main parts ─────────
  b.tag(dip(b, { x: 46.99, y: 15.24, rot: 180, n: 28, text: ["ATMEGA328P-PU", "1626"] }), "mcu"); // pin 1 = top right
  b.tag(usbB(b, { x: -6.2, y: 38.1 }), "usb");
  b.tag(barrelJack(b, { x: -1.8, y: 7.62 }), "jack");
  b.tag(
    qfn(b, { x: 22, y: 37, size: 5, pins: 8, pitch: 0.5, text: ["MEGA16U2", "MU"] }),
    "usbchip",
  );
  b.tag(crystalHC49(b, { x: 14, y: 27.4, text: "16.000" }), "crystal");
  b.tag(sot223(b, { x: 9.5, y: 19.6, text: ["NCP1117", "ST50G"] }), "reg5v");
  b.tag(capElec(b, { x: 17.3, y: 7.8, rot: 90, d: 6.3, h: 5.4, text: ["47", "25V"] }), "caps");
  b.tag(capElec(b, { x: 24.0, y: 7.8, rot: 90, d: 6.3, h: 5.4, text: ["47", "25V"] }), "caps");
  b.tag(button(b, { x: 5.9, y: 49.6, type: "tact6", cap: "black" }), "reset");
  b.tag(header(b, { x: 64.91, y: 27.94, rot: 270, nx: 3, ny: 2, type: "male" }), "icsp"); // pin 1 (MISO) = top left
  [
    [63.64, 30.48, "ICSP MISO", "SPI data from the chip (same line as D12)", "com"],
    [66.18, 30.48, "ICSP 5V", "5 V power", "pwr"],
    [63.64, 27.94, "ICSP SCK", "SPI clock (same line as D13)", "com"],
    [66.18, 27.94, "ICSP MOSI", "SPI data to the chip (same line as D11)", "com"],
    [63.64, 25.4, "ICSP RESET", "reset line of the microcontroller", "ctl"],
    [66.18, 25.4, "ICSP GND", "ground", "gnd"],
  ].forEach((p) => b.pin(...p));
  header(b, { x: 19.05, y: 46.355, nx: 3, ny: 2, type: "male" }); // ICSP2 (ATmega16U2)
  resonator(b, { x: 38.6, y: 22.8 });
  b.tag(led(b, { x: 29.9, y: 42.6, size: "0805", color: "#ffb400" }), "led_l");
  b.tag(led(b, { x: 29.9, y: 38.5, size: "0805", color: "#ffb400" }), "led_txrx");
  b.tag(led(b, { x: 29.9, y: 36.0, size: "0805", color: "#ffb400" }), "led_txrx");
  b.tag(led(b, { x: 58.5, y: 36.5, size: "0805", color: "#19e05a", on: true }), "led_on");

  passives(b, [
    ["polyfuse", 13.0, 45.6, 90, { size: "1812", text: "501" }], // F1
    ["resArray", 15.3, 38.1, 90, { text: "220" }], // RN3 — USB series resistors
    ["cap", 11.9, 35.3, 90, { color: "grey" }],
    ["cap", 11.9, 40.85, 90, { color: "grey" }], // Z1, Z2 varistors
    ["ferrite", 12.6, 33.0, 0, { size: "0805" }], // L1
    ["cap", 15.0, 32.8, 90],
    ["cap", 21.8, 30.5, 0],
    ["cap", 17.6, 34.2, 0], // crystal load caps, decoupling
    ["resArray", 26.5, 37.6, 90, { text: "102" }], // RN2 — LED resistors
    ["resArray", 28.2, 32.6, 0, { text: "102" }], // RN4 — TX/RX series resistors
    ["res", 27.0, 42.6, 0, { text: "102" }],
    ["resArray", 26.2, 21.6, 0, { text: "103" }], // RN1
    ["diode", 18.6, 13.6, 180, { pkg: "sma", text: "M7" }], // D1
    ["sot23", 16.0, 19.6, 0, { n: 3, text: "340" }], // T1 FDN340P
    ["sot23", 21.0, 20.6, 0, { n: 5 }], // U2 LP2985-33
    [
      "soic",
      24.9,
      26.9,
      0,
      { n: 8, pitch: 0.65, bodyW: 3.0, bodyL: 3.0, span: 4.9, h: 1.1, text: ["358"] },
    ], // U5 LMV358
    ["cap", 13.6, 19.3, 90],
    ["cap", 4.3, 19.8, 90, { size: "0805" }],
    ["cap", 20.9, 24.6, 0, { size: "0805" }],
    ["cap", 47.0, 22.3, 0],
    ["cap", 50.6, 22.3, 0],
    ["cap", 24.9, 40.9, 0],
    ["cap", 5.6, 14.4, 0],
    ["res", 34.6, 22.8, 90, { text: "105" }],
    ["res", 61.4, 36.5, 0, { text: "102" }],
  ]);

  // ───────── bottom side: buses from the microcontroller to the headers ─────────
  const k45 = 0.6;
  // D9…D13 wrap around the left end of the chip
  [
    [dipX(0), 39.116],
    [dipX(1), 36.576],
    [dipX(2), 34.036],
    [dipX(3), 31.496],
    [dipX(4), 28.956],
  ].forEach(([px, hx], k) => {
    const yk = 9.95 - 0.65 * k,
      xk = 28.6 - 0.65 * k,
      turn = 36.5 + 1.89 * k;
    TB([
      [px, DIP_YB],
      [px, yk + k45],
      [px - k45, yk],
      [xk + k45, yk],
      [xk, yk + k45],
      [xk, turn],
      [hx, turn + hx - xk],
      [hx, TOP_Y],
    ]);
  });
  TB([
    [dipX(0), DIP_YT],
    [dipX(0), 35.84],
    [41.656, 47.016],
    [41.656, TOP_Y],
  ]); // D8
  TB([
    [45.72, DIP_YB],
    [45.72, 6.7 + k45],
    [45.72 - k45, 6.7],
    [25.35 + k45, 6.7],
    [25.35, 6.7 + k45],
    [25.35, 46.9],
    [23.876, 48.374],
    [23.876, TOP_Y],
  ]); // AREF
  // SDA (A4), SCL (A5) — thread between the ICSP2 pins
  TB([
    [60.96, DIP_YB],
    [60.96, 6.05 + k45],
    [60.96 - k45, 6.05],
    [24.7 + k45, 6.05],
    [24.7, 6.05 + k45],
    [24.7, 39.4],
    [20.32, 43.78],
    [20.32, 48.8],
    [21.336, 49.816],
    [21.336, TOP_Y],
  ]);
  TB([
    [63.5, DIP_YB],
    [63.5, 5.4 + k45],
    [63.5 - k45, 5.4],
    [24.05 + k45, 5.4],
    [24.05, 5.4 + k45],
    [24.05, 37.5],
    [17.78, 43.77],
    [17.78, 48.8],
    [18.796, 49.816],
    [18.796, TOP_Y],
  ]);
  for (let i = 0; i < 5; i++) {
    const px = 60.96 - i * P;
    TB([
      [px, DIP_YT],
      [px, 33],
      [px + P, 33 + P],
      [px + P, TOP_Y],
    ]);
  } // D0…D4
  for (let i = 0; i < 3; i++) {
    const px = 38.1 - i * P,
      t = 24.5 - 1.27 * i;
    TB([
      [px, DIP_YT],
      [px, t],
      [px + 12.7, t + 12.7],
      [px + 12.7, TOP_Y],
    ]);
  } // D5…D7
  TB(
    [
      [45.72, BOT_Y],
      [45.72, 3.7],
      [45.17, 4.25],
      [23.1, 4.25],
      [22.5, 4.85],
      [22.5, 13.4],
    ],
    0.7,
  ); // Vin
  TB(
    [
      [30.48, BOT_Y],
      [30.48, 1.45],
      [31.08, 0.85],
      [37.5, 0.85],
      [38.1, 1.45],
      [38.1, BOT_Y],
    ],
    0.35,
  ); // IOREF = 5V
  TB([
    [34.29, 14.0],
    [62.2, 14.0],
    [63.5, 15.3],
    [63.5, 24.4],
    [63.64, 25.4],
  ]); // RESET → pin 1, ICSP
  TB(
    [
      [36.83, 16.3],
      [29.7, 16.3],
    ],
    0.4,
  ); // 3.3V
  TB(
    [
      [17.6, 16.9],
      [17.9, 17.2],
      [17.9, 41.0],
      [13.0, 45.9],
      [13.0, 49.1],
    ],
    0.5,
  ); // USB 5 V: F1 → T1

  // ───────── top side: analog inputs and power header ─────────
  for (let i = 0; i < 6; i++) {
    const x = 50.8 + i * P;
    T(
      [
        [x, DIP_YB],
        [x, 10.2],
        [x - 1.27, 8.93],
        [x - 1.27, 5.0],
        [x, 3.73],
        [x, BOT_Y],
      ],
      0.28,
    );
  }
  T(
    [
      [38.1, BOT_Y],
      [38.1, 3.73],
      [39.37, 5.0],
      [39.37, 7.62],
      [43.18, DIP_YB],
    ],
    0.5,
  ); // 5V → AVCC
  T(
    [
      [43.18, DIP_YB],
      [43.18, 13.97],
      [48.26, DIP_YT],
    ],
    0.5,
  ); // AVCC → VCC (under the chip)
  T(
    [
      [35.56, BOT_Y],
      [35.56, 3.73],
      [36.83, 5.0],
      [36.83, 16.3],
    ],
    0.4,
  );
  b.via(36.83, 16.3, { d: 0.8 });
  T([
    [33.02, BOT_Y],
    [33.02, 3.73],
    [34.29, 5.0],
    [34.29, 14.0],
  ]);
  b.via(34.29, 14.0);
  b.via(29.7, 16.3, { d: 0.8 });
  T(
    [
      [29.7, 16.3],
      [24.6, 16.3],
      [22.9, 18.0],
      [22.9, 22.6],
      [22.3, 23.2],
      [20.65, 23.2],
      [20.05, 22.6],
      [20.05, 21.8],
    ],
    0.4,
  ); // 3.3V ← U2

  // ───────── top side: power section ─────────
  T(
    [
      [11.8, 7.62],
      [11.8, 12.6],
      [12.8, 13.6],
      [16.9, 13.6],
    ],
    0.8,
  ); // jack → D1
  T(
    [
      [20.3, 13.6],
      [22.5, 13.4],
    ],
    0.8,
  );
  b.via(22.5, 13.4, { d: 1.0 }); // D1 → Vin
  T(
    [
      [22.5, 13.4],
      [24.0, 11.9],
      [24.0, 10.5],
    ],
    0.6,
  ); // Vin → PC2
  T(
    [
      [20.3, 14.2],
      [20.3, 15.6],
      [12.8, 15.6],
      [11.8, 16.4],
    ],
    0.6,
  ); // Vin → regulator IN
  T(
    [
      [9.5, 22.65],
      [17.2, 22.65],
      [18.6, 21.25],
      [18.6, 19.4],
      [20.05, 19.4],
    ],
    0.6,
  ); // regulator OUT → 5V rail → U2
  T(
    [
      [16.0, 20.6],
      [16.0, 22.65],
    ],
    0.4,
  );
  T([
    [15.05, 18.6],
    [15.05, 17.5],
    [14.6, 17.05],
  ]);
  b.via(14.6, 17.0);
  T([
    [16.95, 18.6],
    [16.95, 17.6],
    [17.6, 16.95],
  ]);
  b.via(17.6, 16.9);
  T(
    [
      [17.3, 11.7],
      [15.6, 11.7],
    ],
    0.5,
  );
  b.via(15.2, 11.7, { d: 0.8 });

  // ───────── top side: USB bridge ─────────
  T([
    [8.1, 36.85],
    [14.45, 36.9],
  ]);
  T([
    [11.9, 36.03],
    [11.9, 36.85],
  ]); // D−, Z1
  T([
    [8.1, 39.35],
    [14.45, 39.3],
  ]);
  T([
    [11.9, 40.12],
    [11.9, 39.35],
  ]); // D+, Z2
  T([
    [16.15, 36.9],
    [18.0, 36.9],
    [18.15, 36.75],
    [19.6, 36.75],
  ]);
  T([
    [16.15, 39.3],
    [17.2, 39.3],
    [18.75, 37.75],
    [19.6, 37.75],
  ]);
  T(
    [
      [6.1, 39.35],
      [6.1, 41.0],
      [7.6, 42.5],
      [11.5, 42.5],
      [12.5, 43.5],
      [13.0, 43.6],
    ],
    0.6,
  ); // VBUS → F1
  b.via(13.0, 49.1, { d: 0.8 });
  T(
    [
      [13.0, 47.6],
      [13.0, 49.1],
    ],
    0.6,
  );
  T(
    [
      [16.44, 27.4],
      [18.9, 27.4],
      [20.75, 29.25],
      [20.75, 34.6],
    ],
    0.22,
  ); // crystal
  T(
    [
      [11.56, 27.4],
      [11.56, 30.9],
      [12.4, 31.74],
      [18.6, 31.74],
      [20.25, 33.39],
      [20.25, 34.6],
    ],
    0.22,
  );
  T(
    [
      [22.75, 34.6],
      [22.75, 33.2],
    ],
    0.2,
  );
  b.via(22.75, 33.2);
  T(
    [
      [21.75, 34.6],
      [21.75, 32.4],
    ],
    0.2,
  );
  b.via(21.75, 32.4);
  T(
    [
      [21.25, 39.4],
      [21.25, 41.0],
      [21.59, 41.34],
      [21.59, 45.085],
    ],
    0.22,
  ); // → ICSP2
  T(
    [
      [20.75, 39.4],
      [20.75, 41.2],
      [19.05, 42.9],
      [19.05, 45.085],
    ],
    0.22,
  );
  T(
    [
      [20.25, 39.4],
      [20.25, 40.6],
      [16.51, 44.34],
      [16.51, 45.085],
    ],
    0.22,
  );
  // TX / RX LEDs through RN2
  T(
    [
      [24.4, 36.25],
      [25.2, 36.25],
      [25.35, 36.4],
      [25.65, 36.4],
    ],
    0.2,
  );
  T(
    [
      [24.4, 37.2],
      [25.65, 37.2],
    ],
    0.2,
  );
  T(
    [
      [27.35, 36.4],
      [27.9, 36.4],
      [28.3, 36.0],
      [28.98, 36.0],
    ],
    0.2,
  );
  T(
    [
      [27.35, 37.2],
      [27.8, 37.2],
      [28.25, 37.65],
      [28.25, 38.15],
      [28.6, 38.5],
      [28.98, 38.5],
    ],
    0.2,
  );
  T(
    [
      [30.82, 38.5],
      [30.82, 36.0],
    ],
    0.3,
  );
  // LED "L"
  T([
    [27.73, 42.6],
    [28.98, 42.6],
  ]);
  T([
    [26.27, 42.6],
    [23.7, 42.6],
    [23.3, 43.0],
  ]);
  b.via(23.3, 43.0);
  // UART: 16U2 → RN4 → D0 / D1
  T(
    [
      [24.4, 35.25],
      [25.6, 35.25],
      [27.0, 33.85],
      [27.0, 33.45],
    ],
    0.2,
  );
  T(
    [
      [24.4, 35.75],
      [25.9, 35.75],
      [27.8, 33.85],
      [27.8, 33.45],
    ],
    0.2,
  );
  T(
    [
      [27.0, 31.75],
      [27.0, 27.7],
      [28.5, 26.2],
      [57.84, 26.2],
      [60.96, 23.08],
      [60.96, DIP_YT],
    ],
    0.22,
  );
  T(
    [
      [27.8, 31.75],
      [27.8, 27.6],
      [29.9, 25.5],
      [56.0, 25.5],
      [58.42, 23.08],
      [58.42, DIP_YT],
    ],
    0.22,
  );

  // ───────── top side: around the microcontroller ─────────
  T(
    [
      [40.64, DIP_YT],
      [40.64, 20.9],
      [39.8, 21.74],
      [39.8, 22.3],
    ],
    0.22,
  ); // resonator
  T(
    [
      [43.18, DIP_YT],
      [43.18, 23.7],
      [42.4, 24.48],
      [38.2, 24.48],
      [37.4, 23.7],
      [37.4, 23.3],
    ],
    0.22,
  );
  T([
    [63.64, 30.48],
    [59.69, 30.48],
  ]);
  b.via(59.69, 30.48); // ICSP: MISO
  T([
    [63.64, 27.94],
    [59.69, 27.94],
  ]);
  b.via(59.69, 27.94); //       SCK
  T([
    [66.18, 27.94],
    [64.91, 29.21],
    [57.15, 29.21],
  ]);
  b.via(57.15, 29.21); //       MOSI
  T(
    [
      [66.18, 30.48],
      [64.91, 31.75],
      [64.91, 32.3],
      [63.6, 33.6],
      [63.6, 35.6],
      [62.9, 36.3],
      [62.13, 36.5],
    ],
    0.3,
  );
  b.via(64.91, 32.3, { d: 0.8 });
  T([
    [59.42, 36.5],
    [60.67, 36.5],
  ]);
  b.pad(54.3, 22.5, 0.9, 1.3);
  b.pad(55.5, 22.5, 0.9, 1.3);
  T([
    [54.3, 22.5],
    [55.5, 22.5],
  ]); // RESET-EN solder jumper

  // ───────── silkscreen ─────────
  b.text("ARDUINO", 44.6, 39.6, { size: 2.5, weight: 700 });
  b.text("UNO", 44.6, 32.6, { size: 6.2, weight: 800 });
  const s = (str, x, y, o = {}) => b.text(str, x, y, { size: 0.75, ...o });
  b.text("L", 32.6, 42.6, { size: 0.95, weight: 700 });
  b.text("TX", 32.9, 38.5, { size: 0.95, weight: 700 });
  b.text("RX", 32.9, 36.0, { size: 0.95, weight: 700 });
  b.text("ON", 58.5, 38.3, { size: 0.95, weight: 700 });
  b.text("RESET", 7.9, 45.7, { size: 0.9, weight: 700 });
  b.text("ICSP", 64.9, 22.9, { size: 0.9, weight: 700 });
  b.text("ICSP2", 11.75, 50.75, { size: 0.8, weight: 700, rot: 90 });
  b.text("RESET-EN", 54.9, 21.25, { size: 0.62 });
  b.circle(62.3, 31.9, 0.25, { fill: true }); // ICSP pin 1 mark
  s("Y1", 21.6, 27.6);
  s("D1", 22.7, 15.1);
  s("T1", 14.2, 20.9);
  s("U1", 5.2, 23.0);
  s("U2", 21.0, 18.2);
  s("U3", 18.0, 40.4);
  s("U5", 24.9, 30.4);
  s("RN1", 26.2, 19.6);
  s("RN3", 15.3, 35.6);
  s("RN4", 30.9, 32.6);
  s("ZU4", 31.4, 21.4);
  s("C5", 47.0, 23.5);
  s("C6", 50.6, 23.5);
  s("R2", 33.2, 22.8, { rot: 90 });
  s("+", 19.35, 11.85, { size: 1.0 });
  s("+", 27.6, 11.8, { size: 1.0 });

  // ───────── bottom side: silkscreen ─────────
  b.text("ARDUINO UNO R3", 9.0, 23.6, { size: 1.4, weight: 700, rot: 180, ...BOT });
  b.text("MADE IN ITALY", 9.0, 21.2, { size: 1.0, rot: 180, ...BOT });
  b.text("ATmega328P · 16 MHz · 5 V", 9.0, 19.4, { size: 0.8, rot: 180, ...BOT });
  b.text("SCL", 18.796, 52.6, { size: 0.7, rot: 180, ...BOT });
  b.text("SDA", 21.336, 52.6, { size: 0.7, rot: 180, ...BOT });

  return b.finish();
}
