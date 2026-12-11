/* global __dirname */
/**
 * Real-renderer acceptance for ready-made package models (Sprint 6 Part 2).
 *
 * Uses the actual LabEngine in Chromium with the real curated KiCad PDIP-8 GLB from
 * backend/api/assets/component-models (verified by SHA-256 in the page). The LM393P pin
 * names are datasheet-derived TEST EXPECTATIONS in a fixture, not AI output.
 * - wires the Arduino Uno to the LM393P with real pointer drags;
 * - checks every wire end equals its pin target and that the target lies inside the
 *   imported lead mesh, before and after moving and rotating;
 * - saves, reloads and restores the circuit; validates it;
 * - wires an undocumented (geometry-only) lead and expects "unconfirmed";
 * - captures screenshots (model, close-up, Uno benchmark, wired, rotated, restored).
 *
 * Usage: node tests/browser/hybrid-lab.browser.cjs [--out <dir>]
 */
const { chromium } = require("playwright");
const esbuild = require("esbuild");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");

const outArg = process.argv.indexOf("--out");
const out = path.resolve(
  outArg > 0 ? process.argv[outArg + 1] : path.join(os.tmpdir(), "labassist-hybrid-lab"),
);
fs.mkdirSync(out, { recursive: true });
const assetDir = path.join(__dirname, "../../../../backend/api/assets/component-models");
const manifest = JSON.parse(fs.readFileSync(path.join(assetDir, "manifest.json"), "utf8"));
const entry = manifest.assets.find((asset) => asset.package === "PDIP-8");
const glb = fs.readFileSync(path.join(assetDir, `${entry.sha256}.glb`)).toString("base64");

(async () => {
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
  const html = `<!doctype html><html><head><style>html,body{margin:0;height:100%;background:#eef2f1}.hardware-lab{--background:#eef2f1;width:100vw;height:100vh}#lab{width:100%;height:100%}</style></head><body><div class="hardware-lab"><div id="lab"></div></div><script>${js}</script></body></html>`;
  const browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe",
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  const errors = [];
  const requests = [];
  try {
    const page = await browser.newPage({
      viewport: { width: 1200, height: 800 },
      deviceScaleFactor: 1,
    });
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => requests.push(request.url()));
    await page.route("https://labassist-acceptance.invalid/", (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: html }),
    );
    await page.goto("https://labassist-acceptance.invalid/", { waitUntil: "load" });
    await page.waitForFunction(() => window.labReady === true);
    const settle = () => page.waitForTimeout(400);

    assert.equal(
      await page.evaluate(([sha, b64]) => window.lab.registerAsset(sha, b64), [entry.sha256, glb]),
      true,
      "asset checksum verified in the page",
    );
    const tampered = Buffer.from(glb, "base64");
    tampered[400] ^= 0xff;
    assert.equal(
      await page.evaluate(
        ([sha, b64]) => window.lab.registerAsset(sha, b64),
        ["f".repeat(64), tampered.toString("base64")],
      ),
      false,
    );
    // HYBRID_DEFINITION: a definition persisted by the backend (actual AI output); otherwise the fixture.
    const persisted = process.env.HYBRID_DEFINITION
      ? JSON.parse(fs.readFileSync(process.env.HYBRID_DEFINITION, "utf8"))
      : null;
    const lm = persisted
      ? await page.evaluate((def) => {
          window.lab.register(def);
          return def.id;
        }, persisted)
      : await page.evaluate(
          (e) => window.lab.registerHybrid(e, "generated-lm393p-hybrid-fixture", true),
          entry,
        );
    const raw = await page.evaluate(
      (e) => window.lab.registerHybrid(e, "generated-lm393p-geometry-only-fixture", false),
      entry,
    );
    const pin = (type, name) => page.evaluate(([t, n]) => window.lab.pinIndex(t, n), [type, name]);
    const shot = async (name, parts, x, z, zoom) => {
      await page.evaluate(
        ([p, cx, cz, zm]) => {
          window.lab.setScene({ parts: p, wires: [] });
          window.lab.frame(cx, cz, zm);
        },
        [parts, x, z, zoom],
      );
      await settle();
      await page.screenshot({ path: path.join(out, `${name}.png`) });
    };

    // ---- model alone, close-up and beside the Arduino Uno benchmark
    await shot("lm393p-package-model", [{ id: "c", type: lm, x: 0, z: 0, rot: 0 }], 0, 0, 9);
    assert.equal(await page.evaluate(() => window.lab.geometryOf("c")), "imported");
    await shot(
      "lm393p-package-closeup",
      [{ id: "c", type: lm, x: 0, z: 0, rot: 0 }],
      0.05,
      0.35,
      13,
    );
    await shot(
      "lm393p-with-arduino-uno",
      [
        { id: "uno", type: "arduino-uno", x: -2.2, z: 0, rot: 0 },
        { id: "c", type: lm, x: 1.6, z: 0, rot: 0 },
      ],
      0,
      0,
      2.6,
    );

    // ---- real pointer-drag wiring
    const parts = [
      { id: "uno", type: "arduino-uno", x: -2.2, z: 0, rot: 0 },
      { id: "c", type: lm, x: 1.6, z: 0.2, rot: 0 },
    ];
    await page.evaluate((p) => {
      window.lab.setScene({ parts: p, wires: [] });
      window.lab.frame(-0.2, 0.1, 2.8);
    }, parts);
    await settle();
    const drag = async (from, to, colour) => {
      // Jumpers first; bare DIP leads take the stripped cable, as the lab rules require.
      for (const type of ["jumper-mm", "jumper-mf", "jumper-fm", "jumper-ff", "power"]) {
        await page.evaluate(([t, c]) => window.lab.setWire(t, c), [type, colour]);
        const a = await page.evaluate((r) => window.lab.screenPoint(r), from);
        const b = await page.evaluate((r) => window.lab.screenPoint(r), to);
        assert.ok(a?.visible && b?.visible, "pins must be on screen");
        await page.mouse.move(a.x, a.y);
        await page.mouse.down();
        await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
        await page.mouse.move(b.x, b.y, { steps: 4 });
        await page.mouse.up();
        await settle();
        const notices = await page.evaluate(() => window.lab.notices());
        if (process.env.HYBRID_DEBUG) console.log(type, JSON.stringify(notices).slice(0, 400));
        if (notices.at(-1)?.ok) return { type, notice: notices.at(-1) };
      }
      return { type: null, notice: null };
    };
    const ref = async (partId, type, name) => ({ partId, pin: await pin(type, name) });
    const made = [];
    made.push(
      await drag(await ref("uno", "arduino-uno", "5V"), await ref("c", lm, "VCC"), "#e5484d"),
    );
    made.push(
      await drag(await ref("c", lm, "GND"), await ref("uno", "arduino-uno", "GND1"), "#2b2f33"),
    );
    made.push(
      await drag(await ref("c", lm, "1OUT"), await ref("uno", "arduino-uno", "D2"), "#12a594"),
    );
    made.push(
      await drag(await ref("uno", "arduino-uno", "A0"), await ref("c", lm, "1IN+"), "#f5a524"),
    );
    assert.ok(
      made.every((m) => m.type),
      `all four wires accepted: ${JSON.stringify(made.map((m) => m.type))}`,
    );
    let data = await page.evaluate(() => window.lab.getData());
    assert.equal(data.wires.length, 4);
    await page.screenshot({ path: path.join(out, "lm393p-wired-to-uno.png") });
    const checkEnds = async (label) => {
      const wires = await page.evaluate(() => window.lab.inspectWires());
      for (const wire of wires)
        for (const end of wire.ends) {
          assert.ok(end.gap < 1e-6, `${label}: wire end on pin target (${end.gap})`);
          if (end.onTerminal !== null)
            assert.equal(end.onTerminal, true, `${label}: target inside the imported lead mesh`);
        }
      return wires;
    };
    await checkEnds("initial");
    // Close-up of the wire ends on the imported leads.
    await page.evaluate(() => window.lab.frame(1.6, 0.45, 12));
    await settle();
    await page.screenshot({ path: path.join(out, "lm393p-attachment-closeup.png") });
    await page.evaluate(() => window.lab.frame(-0.2, 0.1, 2.8));
    await settle();
    // ---- move and rotate the package; wires follow
    for (const [x, z, rot] of [
      [2.2, -0.6, 1],
      [1.0, 1.0, 2],
      [2.0, 0.4, 3],
    ]) {
      data = { ...data, parts: data.parts.map((p) => (p.id === "c" ? { ...p, x, z, rot } : p)) };
      await page.evaluate((d) => window.lab.setScene(d), data);
      await settle();
      await checkEnds(`moved to ${x},${z} rot ${rot}`);
    }
    await page.screenshot({ path: path.join(out, "lm393p-wired-rotated.png") });
    const validation = await page.evaluate(() => window.lab.validate());
    // ---- save, reload, restore
    const saved = JSON.stringify(data);
    const restored = await page.evaluate((snapshot) => {
      const back = window.lab.saveAndRestore(JSON.parse(snapshot));
      window.lab.setScene({ parts: [], wires: [] });
      window.lab.setScene(back);
      window.lab.frame(0.2, 0.2, 2.8);
      return back;
    }, saved);
    assert.deepEqual(JSON.parse(JSON.stringify(restored)), JSON.parse(saved));
    await settle();
    await checkEnds("restored");
    await page.screenshot({ path: path.join(out, "lm393p-restored.png") });
    // ---- geometry-only package: connectable, electrically unconfirmed
    await page.evaluate(
      ([r]) => {
        window.lab.setScene({
          parts: [
            { id: "uno", type: "arduino-uno", x: -2.2, z: 0, rot: 0 },
            { id: "g", type: r, x: 1.6, z: 0.2, rot: 0 },
          ],
          wires: [],
        });
        window.lab.frame(-0.2, 0.1, 2.8);
      },
      [raw],
    );
    await settle();
    const unconfirmed = await drag(
      await ref("uno", "arduino-uno", "5V"),
      { partId: "g", pin: 7 },
      "#e5484d",
    );
    assert.equal(unconfirmed.notice?.electrical, "unconfirmed");
    await page.screenshot({ path: path.join(out, "lm393p-geometry-only-unconfirmed.png") });

    assert.deepEqual(errors, []);
    assert.deepEqual(
      requests.filter((url) => url !== "https://labassist-acceptance.invalid/"),
      [],
      "no network requests",
    );
    const report = {
      definition: persisted
        ? `persisted ${persisted.id} (${persisted.generation?.status})`
        : "fixture",
      asset: { id: entry.id, sha256: entry.sha256, license: entry.license.spdx },
      wireTypes: made.map((m) => m.type),
      validation,
      out,
    };
    fs.writeFileSync(path.join(out, "hybrid-acceptance.json"), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
    console.log(
      "PASS: package model renders, wires with real drags, follows moves and rotations, restores, and marks undocumented leads unconfirmed.",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
