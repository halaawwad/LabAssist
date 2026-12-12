// Run from repo root with REPORT_SUPERVISOR_ID and REPORT_TEST_PASSWORD against the CropBot demo data.
// Reads submitted snapshots and generates a local preview; does not save or submit anything.
const { chromium } = require("../node_modules/playwright");
(async () => {
  const a = await fetch("http://127.0.0.1:3100/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      role: "SUPERVISOR",
      identifier: process.env.REPORT_SUPERVISOR_ID,
      password: process.env.REPORT_TEST_PASSWORD,
    }),
  }).then((r) => r.json());
  const b = await chromium.launch({
    executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
    headless: true,
  });
  try {
    const c = await b.newContext({ viewport: { width: 390, height: 844 } });
    await c.addInitScript((t) => {
      if (window === top && sessionStorage) sessionStorage.setItem("labassist.refresh.v1", t);
      window.addEventListener("message", (e) => {
        if (e.data?.type === "generate") window.reportRequest = e.data;
      });
    }, a.refreshToken);
    const p = await c.newPage(),
      errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto("http://127.0.0.1:8140/native/supervisor/reports");
    await p.getByRole("button", { name: "Final report", exact: true }).click();
    await p
      .getByRole("button", { name: "Project group: CropBot", exact: true })
      .waitFor({ timeout: 60000 });
    await p.getByRole("button", { name: "Project group: CropBot", exact: true }).click();
    const groups = await p.getByRole("radio").allTextContents();
    if (groups.length !== 2 || !groups.some((s) => s.includes("Parking")))
      throw Error("Missing current group: " + groups.join(","));
    await p.getByRole("radio", { name: "CropBot", exact: true }).click();
    await p
      .getByRole("button", { name: "Report structure", exact: true })
      .waitFor({ timeout: 60000 });
    await p.getByRole("button", { name: "Refresh reports", exact: true }).click();
    await p
      .getByRole("button", { name: "Report structure", exact: true })
      .waitFor({ timeout: 60000 });
    await p.getByRole("button", { name: "Preview PDF", exact: true }).click();
    await p
      .locator('iframe[title="Final report PDF preview"]')
      .waitFor({ state: "visible", timeout: 90000 });
    const requests = await Promise.all(
      p
        .frames()
        .map((f) =>
          f
            .evaluate(() =>
              window.reportRequest
                ? {
                    sections: window.reportRequest.document.sections.length,
                    blocks: window.reportRequest.document.sections.reduce(
                      (n, s) => n + s.blocks.length,
                      0,
                    ),
                    images: window.reportRequest.document.sections
                      .flatMap((s) => s.blocks)
                      .filter((b) => b.kind === "image").length,
                    unresolved: JSON.stringify(window.reportRequest.document).includes(
                      "labassist-report-asset:v1:",
                    ),
                  }
                : null,
            )
            .catch(() => null),
        ),
    );
    const doc = requests.find(Boolean);
    if (!doc || doc.sections < 10 || doc.blocks < 15 || doc.unresolved)
      throw Error("Submitted report content missing: " + JSON.stringify(doc));
    console.log(
      "PASS supervisor has CropBot and Parking in current semester; CropBot submitted PDF opens with actual content " +
        JSON.stringify(doc),
    );
    if (errors.length) throw Error(errors.join(";"));
    console.log("ERRORS []");
    await p.screenshot({ path: ".local/supervisor-cropbot-pdf-fixed.png" });
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
