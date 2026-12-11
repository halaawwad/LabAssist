/* global __dirname */
/**
 * Real-renderer acceptance for generated components in the Hardware Lab.
 *
 * Bundles the actual LabEngine and model factory with deterministic generated-component
 * fixtures, runs them in Chromium (WebGL via SwiftShader) and:
 * - wires parts with real pointer drags between pins (existing ↔ generated,
 *   generated ↔ existing, generated ↔ generated, undocumented terminal);
 * - checks that every wire end equals its pin target and that the target lies on the
 *   drawn terminal, before and after moving and rotating parts;
 * - checks wire colour changes, deletion, save/reload/restore and validation results;
 * - captures screenshots of each model and of comparisons with the built-in models.
 *
 * Usage: node tests/browser/generated-lab.browser.cjs [--out <dir>]
 * CHROME_PATH selects the Chromium executable (default: installed Google Chrome on Windows).
 */
const { chromium } = require("playwright");
const esbuild = require("esbuild");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");

const outArg = process.argv.indexOf("--out");
const out = path.resolve(
  outArg > 0 ? process.argv[outArg + 1] : path.join(os.tmpdir(), "labassist-generated-lab"),
);
fs.mkdirSync(out, { recursive: true });

async function bundle() {
  const result = await esbuild.build({
    entryPoints: [path.join(__dirname, "generated-lab.entry.ts")],
    bundle: true,
    format: "iife",
    platform: "browser",
    write: false,
    tsconfig: path.join(__dirname, "../../tsconfig.json"),
    logLevel: "silent",
  });
  const js = result.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
  return `<!doctype html><html><head><style>html,body{margin:0;height:100%;background:#eef2f1}.hardware-lab{--background:#eef2f1;width:100vw;height:100vh}#lab{width:100%;height:100%}</style></head><body><div class="hardware-lab"><div id="lab"></div></div><script>${js}</script></body></html>`;
}

(async () => {
  const html = await bundle();
  const browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe",
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  const errors = [];
  const open = async () => {
    const page = await browser.newPage({
      viewport: { width: 1200, height: 800 },
      deviceScaleFactor: 1,
    });
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("https://labassist-acceptance.invalid/", (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: html }),
    );
    await page.goto("https://labassist-acceptance.invalid/", { waitUntil: "load" });
    await page.waitForFunction(() => window.labReady === true);
    return page;
  };
  const settle = (page) => page.waitForTimeout(400);
  try {
    let page = await open();
    const ids = await page.evaluate(() => window.lab.ids);
    const pin = (type, name) => page.evaluate(([t, n]) => window.lab.pinIndex(t, n), [type, name]);

    // ---- screenshots: each generated model alone, then beside its built-in counterpart
    const shots = [
      [
        "arduino-nano-generated",
        [{ id: "a", type: ids.ARDUINO_NANO, x: 0, z: 0, rot: 0 }],
        0,
        0,
        6.5,
      ],
      ["hc-sr04-generated", [{ id: "a", type: ids.HC_SR04, x: 0, z: 0, rot: 0 }], 0, 0, 6.5],
      ["ne555p-generated", [{ id: "a", type: ids.NE555P, x: 0, z: 0, rot: 0 }], 0, 0, 18],
      ["sg90-generated", [{ id: "a", type: ids.SG90, x: 0, z: 0, rot: 0 }], -0.3, 0, 6.5],
      [
        "screw-terminal-generated",
        [{ id: "a", type: ids.SCREW_TERMINAL, x: 0, z: 0, rot: 0 }],
        0,
        0,
        16,
      ],
      [
        "ds18b20-probe-incomplete",
        [{ id: "a", type: ids.DS18B20_PROBE, x: 0, z: 0, rot: 0 }],
        0,
        0,
        4.4,
      ],
      [
        "legacy-approximate-fallback",
        [{ id: "a", type: ids.LEGACY_PUMP, x: 0, z: 0, rot: 0 }],
        0,
        0,
        3,
      ],
      [
        "compare-nano",
        [
          { id: "a", type: ids.ARDUINO_NANO, x: -1.6, z: 0, rot: 0 },
          { id: "b", type: "arduino-nano", x: 1.6, z: 0, rot: 1 },
        ],
        0,
        0,
        3.4,
      ],
      [
        "compare-hc-sr04",
        [
          { id: "a", type: ids.HC_SR04, x: 0, z: -0.9, rot: 0 },
          { id: "b", type: "hc-sr04", x: 0, z: 1.1, rot: 0 },
        ],
        0,
        0,
        3.6,
      ],
      [
        "compare-sg90",
        [
          { id: "a", type: ids.SG90, x: -1.3, z: 0, rot: 0 },
          { id: "b", type: "sg90", x: 1.3, z: 0, rot: 0 },
        ],
        0,
        0,
        3.6,
      ],
      [
        "compare-ne555p-with-uno",
        [
          { id: "a", type: ids.NE555P, x: 3.2, z: 0, rot: 0 },
          { id: "b", type: "arduino-uno", x: 0, z: 0, rot: 0 },
        ],
        1.2,
        0,
        2.4,
      ],
      ["benchmark-arduino-uno", [{ id: "a", type: "arduino-uno", x: 0, z: 0, rot: 0 }], 0, 0, 2.6],
    ];
    for (const [name, parts, x, z, zoom] of shots) {
      await page.evaluate(
        ([p, cx, cz, zm]) => {
          window.lab.setScene({ parts: p, wires: [] });
          window.lab.frame(cx, cz, zm);
        },
        [parts, x, z, zoom],
      );
      await settle(page);
      await page.screenshot({ path: path.join(out, `${name}.png`) });
    }

    // ---- interactive wiring with real pointer drags
    const parts = [
      { id: "uno", type: "arduino-uno", x: -2.5, z: -0.5, rot: 0 },
      { id: "hc", type: ids.HC_SR04, x: 2.8, z: -1.8, rot: 0 },
      { id: "nano", type: ids.ARDUINO_NANO, x: 1.2, z: 2.6, rot: 0 },
      { id: "probe", type: ids.DS18B20_PROBE, x: 4.6, z: 1.4, rot: 0 },
    ];
    await page.evaluate((p) => {
      window.lab.setScene({ parts: p, wires: [] });
      window.lab.frame(0.8, 0.4, 1.9);
    }, parts);
    await settle(page);
    const drag = async (from, to, type, colour) => {
      await page.evaluate(([t, c]) => window.lab.setWire(t, c), [type, colour]);
      const a = await page.evaluate((r) => window.lab.screenPoint(r), from);
      const b = await page.evaluate((r) => window.lab.screenPoint(r), to);
      assert.ok(a?.visible && b?.visible, "pins must be on screen");
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
      await page.mouse.move(b.x, b.y, { steps: 4 });
      await page.mouse.up();
      await settle(page);
      return page.evaluate(() => window.lab.notices());
    };
    const ref = async (partId, type, name) => ({ partId, pin: await pin(type, name) });
    const results = [];
    results.push(
      await drag(
        await ref("uno", "arduino-uno", "5V"),
        await ref("hc", ids.HC_SR04, "VCC"),
        "jumper-mf",
        "#e5484d",
      ),
    );
    results.push(
      await drag(
        await ref("hc", ids.HC_SR04, "GND"),
        await ref("uno", "arduino-uno", "GND1"),
        "jumper-fm",
        "#2b2f33",
      ),
    );
    results.push(
      await drag(
        await ref("uno", "arduino-uno", "D9"),
        await ref("hc", ids.HC_SR04, "Trig"),
        "jumper-mf",
        "#12a594",
      ),
    );
    results.push(
      await drag(
        await ref("hc", ids.HC_SR04, "Echo"),
        await ref("nano", ids.ARDUINO_NANO, "D2"),
        "jumper-ff",
        "#3e9bf0",
      ),
    );
    results.push(
      await drag(
        { partId: "probe", pin: 0 },
        await ref("uno", "arduino-uno", "D2"),
        "power",
        "#f5a524",
      ),
    );
    // A wrong cable is refused with a suggestion; nothing is added.
    results.push(
      await drag(
        await ref("uno", "arduino-uno", "D10"),
        await ref("hc", ids.HC_SR04, "Echo"),
        "jumper-mm",
        "#8e4ec6",
      ),
    );
    const accepted = results.map((notices) => notices.at(-1));
    assert.deepEqual(
      accepted.map((n) => n.ok),
      [true, true, true, true, true, false],
    );
    assert.equal(accepted[4].electrical, "unconfirmed");
    assert.equal(accepted[5].suggested, "jumper-mf");
    let data = await page.evaluate(() => window.lab.getData());
    assert.equal(data.wires.length, 5);
    // Stable pin ids are recorded for generated pins.
    assert.equal(data.wires[0].to.pinId, "t1-vcc");
    await page.screenshot({ path: path.join(out, "wired-lab.png") });

    const checkEnds = async (label) => {
      const wires = await page.evaluate(() => window.lab.inspectWires());
      for (const wire of wires)
        for (const end of wire.ends) {
          assert.ok(end.gap < 1e-5, `${label}: wire ${wire.id} end is ${end.gap} from its pin`);
          if (end.onTerminal !== null)
            assert.equal(
              end.onTerminal,
              true,
              `${label}: wire ${wire.id} end is not on a drawn terminal`,
            );
        }
      return wires;
    };
    await checkEnds("initial");
    // ---- move and rotate wired generated parts; endpoints must follow
    for (const [x, z, rot] of [
      [3.4, 0.2, 1],
      [2.2, -2.6, 2],
      [3.6, 0.6, 3],
    ]) {
      data.parts = data.parts.map((p) =>
        p.id === "hc" ? { ...p, x, z, rot } : p.id === "nano" ? { ...p, rot: (rot + 1) % 4 } : p,
      );
      await page.evaluate((d) => window.lab.setScene(d), data);
      await checkEnds(`after move/rotate ${x},${z},${rot}`);
    }
    await page.screenshot({ path: path.join(out, "wired-lab-rotated.png") });
    // ---- colour change and deletion through ordinary circuit edits
    data.wires[0].color = "#8e4ec6";
    data.wires = data.wires.filter((w) => w.id !== "w3");
    await page.evaluate((d) => window.lab.setScene(d), data);
    const edited = await checkEnds("after edit");
    assert.equal(edited.length, 4);
    assert.equal(edited[0].colour, "8e4ec6");
    // ---- validation: known compatible, unconfirmed, no faults
    const validation = await page.evaluate(() => window.lab.validate());
    assert.equal(validation.badWires, 0);
    assert.equal(validation.unconfirmedWires, 1);
    assert.equal(validation.okWires, 3);
    // ---- save, reload the renderer, restore
    const saved = JSON.stringify(data);
    await page.close();
    page = await open();
    await page.evaluate((d) => {
      window.lab.setScene(JSON.parse(d));
      window.lab.frame(0.8, 0.4, 1.9);
    }, saved);
    const restored = await checkEnds("after restore");
    assert.deepEqual(
      JSON.parse(JSON.stringify(await page.evaluate(() => window.lab.getData()))),
      JSON.parse(saved),
    );
    assert.equal(restored.length, 4);
    await page.screenshot({ path: path.join(out, "restored-lab.png") });
    if (process.env.ACCEPTANCE_DEFINITION) {
      const def = JSON.parse(fs.readFileSync(process.env.ACCEPTANCE_DEFINITION, "utf8"));
      // A persisted ready-made package model: register its verified bytes as the lab route does.
      const asset = def.engineering?.asset;
      if (asset?.sha256) {
        const bytes = fs.readFileSync(
          path.join(
            __dirname,
            "../../../../backend/api/assets/component-models",
            `${asset.sha256}.glb`,
          ),
        );
        assert.equal(
          await page.evaluate(
            ([sha, b64]) => window.lab.registerAsset(sha, b64),
            [asset.sha256, bytes.toString("base64")],
          ),
          true,
        );
      }
      await page.evaluate((model) => {
        window.lab.register(model);
        window.lab.setScene({
          parts: [
            { id: "uno", type: "arduino-uno", x: -2.5, z: 0, rot: 0 },
            { id: "generated", type: model.id, x: 2.5, z: 0, rot: 0 },
          ],
          wires: [],
        });
        window.lab.frame(0, 0, 1.9);
      }, def);
      await settle(page);
      await page.screenshot({ path: path.join(out, "persisted-component-with-arduino.png") });
      if (process.env.ACCEPTANCE_INSPECT_ONLY === "1") {
        await page.evaluate((model) => {
          window.lab.setScene({
            parts: [{ id: "generated", type: model.id, x: 0, z: 0, rot: 0 }],
            wires: [],
          });
          window.lab.frame(0, 0, 5);
        }, def);
        await settle(page);
        await page.screenshot({ path: path.join(out, "persisted-component-closeup.png") });
      } else {
        const generatedPin = await pin(def.id, "VCC");
        const unoPin = await pin("arduino-uno", "5V");
        assert.ok(generatedPin >= 0 && unoPin >= 0);
        const notices = await drag(
          { partId: "uno", pin: unoPin },
          { partId: "generated", pin: generatedPin },
          "jumper-mf",
          "#e5484d",
        );
        assert.equal(notices.at(-1)?.ok, true, "persisted model is interactively wireable");
        let scene = await page.evaluate(() => window.lab.getData());
        assert.equal(scene.wires.length, 1);
        scene.parts[1].x += 1;
        scene.parts[1].rot = 1;
        await page.evaluate((next) => window.lab.setScene(next), scene);
        const ends = await page.evaluate(() => window.lab.inspectWires());
        assert.ok(ends[0].ends.every((end) => end.gap < 1e-5));
        const savedScene = JSON.stringify(scene);
        const persistedScene = await page.evaluate((snapshot) => {
          const restored = window.lab.saveAndRestore(snapshot);
          window.lab.setScene({ parts: [], wires: [] });
          window.lab.setScene(restored);
          return restored;
        }, scene);
        assert.deepEqual(persistedScene, JSON.parse(savedScene));
        assert.deepEqual(await page.evaluate(() => window.lab.getData()), JSON.parse(savedScene));
        console.log(
          "PASS: persisted mocked definition renders, wires, moves, rotates and restores offline.",
        );
      }
    }
    await page.evaluate(() => window.lab.frame(0, 0, 1.9));
    const zoomBefore = await page.evaluate(() => window.lab.cameraZoom());
    const wiresBeforeCancel = (await page.evaluate(() => window.lab.getData())).wires.length;
    await page.evaluate(() => {
      const canvas = document.querySelector("#lab canvas");
      const event = (type, id, x, y) =>
        new PointerEvent(type, {
          pointerId: id,
          pointerType: "touch",
          clientX: x,
          clientY: y,
          bubbles: true,
        });
      canvas.dispatchEvent(event("pointerdown", 41, 500, 400));
      canvas.dispatchEvent(event("pointerdown", 42, 600, 400));
      window.dispatchEvent(event("pointermove", 42, 700, 400));
      window.dispatchEvent(event("pointercancel", 42, 700, 400));
      window.dispatchEvent(event("pointerup", 41, 500, 400));
    });
    assert.ok(
      (await page.evaluate(() => window.lab.cameraZoom())) > zoomBefore,
      "pinch increases zoom",
    );
    assert.equal(
      (await page.evaluate(() => window.lab.getData())).wires.length,
      wiresBeforeCancel,
      "cancel does not add a wire",
    );
    assert.deepEqual(errors, []);
    console.log(
      `PASS: generated components render, wire (5 drags, 1 refused), follow moves/rotations, edit, validate and restore. Screenshots: ${out}`,
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
