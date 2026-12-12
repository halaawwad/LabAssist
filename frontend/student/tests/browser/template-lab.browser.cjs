// Offline fixture previews through the production LabEngine and model factory.
const path = require("path"),
  fs = require("fs");
const { chromium } = require("../../../../mobile/node_modules/playwright");
const esbuild = require("../../../../mobile/node_modules/esbuild");
(async () => {
  const out = path.resolve(__dirname, "../../../../../temp/template-lab-previews");
  fs.mkdirSync(out, { recursive: true });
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
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } }),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("https://offline.invalid/", (r) =>
      r.fulfill({ status: 200, contentType: "text/html", body: html }),
    );
    await page.goto("https://offline.invalid/");
    await page.waitForFunction(() => window.labReady);
    await page.evaluate(() => window.lab.registerTemplateFixtures());
    for (const name of ["sensor", "controller"]) {
      await page.evaluate((name) => {
        window.lab.setScene({
          parts: [{ id: "fixture", type: `generated-local-${name}`, x: 0, z: 0, rot: 0 }],
          wires: [],
        });
        window.lab.frame(0, 0, 5);
      }, name);
      if ((await page.evaluate(() => window.lab.geometryOf("fixture"))) !== "engineered")
        throw Error(`Fixture ${name} did not render engineered geometry`);
      for (const view of ["top", "side", "perspective"]) {
        await page.evaluate((v) => window.lab.fixtureView(v), view);
        await page.waitForTimeout(250);
        await page.screenshot({ path: path.join(out, `${name}-${view}.png`) });
      }
    }
    if (errors.length) throw Error(errors.join("\n"));
    console.log(`Six production lab screenshots: ${out}`);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
