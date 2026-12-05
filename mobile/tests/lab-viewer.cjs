/* global __dirname */
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe",
    args: ["--use-angle=swiftshader"],
  });
  const page = await browser.newPage({ viewport: { width: 600, height: 500 } });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    const source = fs.readFileSync(
      path.join(__dirname, "../src/lib/labViewer.generated.ts"),
      "utf8",
    );
    const marker = "export const labHTML = ";
    const html = JSON.parse(
      source.slice(source.indexOf(marker) + marker.length).replace(/;\s*$/, ""),
    );
    await page.setContent(
      html.replace(
        "<script>",
        "<script>window.__labEvents=[];window.ReactNativeWebView={postMessage:(s)=>window.__labEvents.push(JSON.parse(s))};",
      ),
      { waitUntil: "load" },
    );
    await page.waitForFunction(() => window.__labEvents?.some((e) => e.type === "ready"));
    const { models } = require("../assets/data/hardware.json");
    const nodes = models.map((m, i) => ({
      model: m.id,
      x: (i % 8) * 3 - 12,
      z: Math.floor(i / 8) * 4 - 12,
    }));
    const from = models.findIndex((m) => m.id === "arduino-uno");
    const to = models.findIndex((m) => m.id === "led-red");
    await page.evaluate(count=>window.__expectedLabNodes=count,nodes.length);
    await page.evaluate(
      (data) => window.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(data) })),
      {
        type: "scene",
        nodes,
        wires: [{ from, to, fromPin: 0, toPin: 0, color: "#e5484d", kind: "power" }],
      },
    );
    await page.waitForFunction(() =>
      window.__labEvents?.some((e) => e.type === "rendered" && e.nodes === window.__expectedLabNodes && e.wires === 1),
    );
    assert.deepEqual(errors, []);
    fs.mkdirSync(path.join(__dirname,"../.expo/screenshots"),{recursive:true});
    await page.screenshot({ path: path.join(__dirname, "../.expo/screenshots/lab-offline.png") });
    console.log(`PASS: all ${models.length} original models and a wire render offline in WebGL.`);
  } catch (error) {
    console.error("Viewer events:", await page.evaluate(() => window.__labEvents));
    console.error("Viewer errors:", errors);
    throw error;
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
