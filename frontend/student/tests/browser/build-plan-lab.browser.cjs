// Offline interactive LabEngine acceptance using the production model factory.
const path = require("node:path"),
  fs = require("node:fs"),
  assert = require("node:assert/strict");
const { chromium } = require("../../../../mobile/node_modules/playwright");
const esbuild = require("../../../../mobile/node_modules/esbuild");
(async () => {
  const value = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, "../../../../../temp/build-plan-model.json"), "utf8"),
  );
  const terminal = value.engineering.terminals[0],
    p = terminal.positionMm;
  const def = {
    id: "generated-plan-lab-fixture",
    name: "Offline planned module",
    category: "Sensors",
    w: 2.25,
    d: 1.5,
    h: 0.6,
    color: "#247b55",
    vMax: 0,
    draw: 0,
    geometryScale: { mmPerSceneUnit: 20 },
    spec: value.partSpec,
    engineering: value.engineering,
    pins: [
      {
        id: terminal.id,
        name: terminal.name,
        kind: terminal.kind,
        dir: "out",
        connector: "solder",
        terminalType: terminal.terminalType,
        position: [p.x / 20, p.y / 20, p.z / 20],
      },
    ],
  };
  const bundle = await esbuild.build({
    entryPoints: [path.join(__dirname, "generated-lab.entry.ts")],
    bundle: true,
    format: "iife",
    platform: "browser",
    write: false,
    tsconfig: path.join(__dirname, "../../tsconfig.json"),
  });
  const html = `<!doctype html><html><head><style>html,body,.hardware-lab,#lab{margin:0;width:100%;height:100%;background:#eef2f1}</style></head><body><div class="hardware-lab"><div id="lab"></div></div><script>${bundle.outputFiles[0].text.replace(/<\/script/gi, "<\\/script")}</script></body></html>`;
  const browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } }),
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.route("https://offline.invalid/", (r) =>
      r.fulfill({ status: 200, contentType: "text/html", body: html }),
    );
    await page.goto("https://offline.invalid/");
    await page.waitForFunction(() => window.labReady);
    await page.evaluate((def) => {
      window.lab.register(def);
      window.lab.setScene({
        parts: [
          { id: "planned", type: def.id, x: 1.8, z: 0, rot: 0 },
          { id: "existing", type: "resistor-220", x: -1.8, z: 0, rot: 0 },
        ],
        wires: [],
      });
      window.lab.frame(0, 0, 3);
      window.lab.setWire("power", "#e5484d");
    }, def);
    const a = await page.evaluate(() => window.lab.screenPoint({ partId: "planned", pin: 0 }));
    const b = await page.evaluate(() => window.lab.screenPoint({ partId: "existing", pin: 0 }));
    assert.ok(a?.visible && b?.visible);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 12 });
    await page.mouse.up();
    let scene = await page.evaluate(() => window.lab.getData());
    const notices = await page.evaluate(() => window.lab.notices());
    assert.equal(scene.wires.length, 1, JSON.stringify(notices));
    assert.equal(scene.wires[0].from.pinId, "pin-1");
    async function check(label) {
      const wires = await page.evaluate(() => window.lab.inspectWires());
      assert.equal(wires.length, 1);
      for (const end of wires[0].ends) {
        assert.ok(end.gap < 1e-5, `${label}: ${end.gap}`);
        if (end.onTerminal !== null)
          assert.equal(end.onTerminal, true, `${label}: missing drawn terminal`);
      }
    }
    await check("initial");
    await page.screenshot({
      path: path.resolve(__dirname, "../../../../../temp/build-plan-lab-wired.png"),
    });
    scene.parts[0].x = 2.6;
    scene.parts[0].z = 1;
    scene.parts[0].rot = 1;
    scene.parts[1].rot = 2;
    await page.evaluate((data) => window.lab.setScene(data), scene);
    await check("moved and rotated");
    await page.screenshot({
      path: path.resolve(__dirname, "../../../../../temp/build-plan-lab-rotated.png"),
    });
    const reopened = await page.evaluate((data) => window.lab.saveAndRestore(data), scene);
    assert.deepEqual(reopened, scene);
    await page.reload();
    await page.waitForFunction(() => window.labReady);
    await page.evaluate(
      ([def, data]) => {
        window.lab.register(def);
        window.lab.setScene(data);
        window.lab.frame(0, 0, 3);
      },
      [def, reopened],
    );
    await check("reopened");
    await page.screenshot({
      path: path.resolve(__dirname, "../../../../../temp/build-plan-lab-restored.png"),
    });
    assert.deepEqual(errors, []);
    console.log(
      "PASS planned terminal connected by pointer; move, rotate, save, reopen and wire alignment",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
