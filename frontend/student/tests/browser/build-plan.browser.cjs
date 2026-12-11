// Run after backend/api/tools/build-plan-fixture.ts; entirely offline.
const path = require("node:path"),
  fs = require("node:fs");
const { chromium } = require("../../../../mobile/node_modules/playwright");
const esbuild = require("../../../../mobile/node_modules/esbuild");
(async () => {
  const data = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, "../../../../../temp/build-plan-model.json"), "utf8"),
  );
  const bundle = await esbuild.build({
    entryPoints: [path.join(__dirname, "build-plan.entry.ts")],
    bundle: true,
    format: "iife",
    platform: "browser",
    write: false,
    tsconfig: path.join(__dirname, "../../tsconfig.json"),
  });
  const browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript((value) => {
      window.planFixture = value;
    }, data);
    await page.route("https://offline.invalid/", (route) =>
      route.fulfill({
        status: 200,
        contentType: "text/html",
        body: `<!doctype html><body style="margin:0"><script>${bundle.outputFiles[0].text.replace(/<\/script/gi, "<\\/script")}</script></body>`,
      }),
    );
    await page.goto("https://offline.invalid/");
    await page.waitForFunction(() => window.planRendered > 0);
    await page.screenshot({
      path: path.resolve(__dirname, "../../../../../temp/build-plan-render.png"),
    });
    if (errors.length) throw Error(errors.join("\n"));
    console.log(
      "Rendered planned model; screenshot saved in D:/LabAssist/temp/build-plan-render.png",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
