const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("offline mobile PDF bundle embeds every font registered by the web report renderer", () => {
  const root = path.resolve(__dirname, "../..");
  const renderer = fs.readFileSync(
    path.join(root, "frontend/student/src/lib/reportPdf.tsx"),
    "utf8",
  );
  const html = fs.readFileSync(path.join(root, "mobile/assets/engines/report.html"), "utf8");
  const fonts = [...renderer.matchAll(/src:\s*["']\/report-fonts\/([^"']+\.ttf)["']/g)].map(
    (m) => m[1],
  );
  assert.ok(fonts.length >= 4, "Arabic and Latin regular/bold fonts must be registered");
  for (const name of fonts) {
    const bytes = fs.readFileSync(path.join(root, "frontend/student/public/report-fonts", name));
    assert.ok(
      bytes.readUInt32BE(0) === 0x00010000 || bytes.toString("ascii", 0, 4) === "OTTO",
      `${name} must be a real font, not an HTML fallback`,
    );
    assert.ok(
      html.includes(`data:font/ttf;base64,${bytes.toString("base64")}`),
      `${name} missing from offline report engine; rebuild mobile/tools/build-report-engine.cjs`,
    );
  }
  assert.ok(
    !html.includes("/report-fonts/"),
    "Report engine must not fetch fonts from the Expo origin",
  );
});
