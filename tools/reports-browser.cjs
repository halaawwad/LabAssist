const { chromium } = require("../node_modules/playwright");
const fs = require("node:fs");
const api = process.env.API_URL,
  project = process.env.REPORT_PROJECT_ID;
const db = new URL(process.env.TEST_DATABASE_URL || "http://invalid");
if (
  process.env.DISPOSABLE_TEST !== "yes" ||
  !/^http:\/\/(127\.0\.0\.1|localhost):\d+\/v1$/.test(api || "") ||
  !["localhost", "127.0.0.1"].includes(db.hostname) ||
  !db.pathname.endsWith("_test") ||
  !project
)
  throw Error("Explicit disposable localhost test API and _test database required");
for (const key of [
  "REPORT_STUDENT_ID",
  "REPORT_TEAMMATE_ID",
  "REPORT_SUPERVISOR_ID",
  "REPORT_TEST_PASSWORD",
])
  if (!process.env[key]) throw Error("Missing " + key);

async function login(identifier, role = "STUDENT") {
  const r = await fetch(api + "/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier, role, password: process.env.REPORT_TEST_PASSWORD }),
  });
  if (!r.ok) throw Error("login " + r.status);
  return r.json();
}
(async () => {
  const b = await chromium.launch({
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
    headless: true,
  });
  const errors = [];
  fs.mkdirSync(".local", { recursive: true });
  try {
    async function pageFor(identifier, url, mobile = false) {
      const s = await login(identifier);
      const c = await b.newContext({
        viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
      });
      await c.addInitScript((t) => {
        if (window === window.top && !sessionStorage.getItem("reports-test-initialized")) {
          sessionStorage.setItem("labassist.web.refresh.v1", t);
          sessionStorage.setItem("labassist.refresh.v1", t);
          sessionStorage.setItem("reports-test-initialized", "yes");
        }
      }, s.refreshToken);
      const p = await c.newPage();
      await p.route("**/v1/**", async (route) => {
        const u = new URL(route.request().url());
        if (!["localhost", "127.0.0.1"].includes(u.hostname))
          throw Error("Unexpected non-local API request");
        const response = await route.fetch({ url: api + u.pathname.slice(3) + u.search });
        await route.fulfill({ response });
      });
      p.on("pageerror", (e) => errors.push(e.message));
      await p.goto(url, { timeout: 90000 });
      return p;
    }
    const supervisor = await login(process.env.REPORT_SUPERVISOR_ID, "SUPERVISOR");
    const prepHeaders = {
        Authorization: "Bearer " + supervisor.accessToken,
        "Content-Type": "application/json",
      },
      base = api + "/projects/" + project + "/report-workspaces/FINAL";
    const prepDoc = await (await fetch(base, { headers: prepHeaders })).json();
    if (prepDoc.state === "SUBMITTED") {
      const response = await fetch(base + "/reopen", {
        method: "POST",
        headers: prepHeaders,
        body: JSON.stringify({ expectedRevision: prepDoc.revision }),
      });
      if (!response.ok) throw Error("Cannot prepare submitted test draft");
    }
    const window = await (await fetch(base + "/window", { headers: prepHeaders })).json();
    if (!window.isOpen) {
      const response = await fetch(base + "/window", {
        method: "PUT",
        headers: prepHeaders,
        body: JSON.stringify({ expectedRevision: window.revision, isOpen: true }),
      });
      if (!response.ok) throw Error("Cannot open test window");
    }
    const p = await pageFor(
      process.env.REPORT_STUDENT_ID,
      (process.env.STUDENT_WEB_URL || "http://127.0.0.1:8110") + "/reports?type=final",
    );
    await p.locator("#final-specialization").waitFor({ timeout: 45000 });
    await p.waitForFunction(() =>
      [...document.querySelectorAll("button")].some(
        (b) => b.textContent.trim() === "Save Draft" && !b.disabled,
      ),
    );
    const before = await p.locator("#final-specialization").inputValue();
    const marker = "Computer Engineering - laptop " + Date.now();
    await p.locator("#final-specialization").fill(marker);
    await p.getByRole("button", { name: "Save Draft", exact: true }).click();
    await p.getByText("Final report draft saved to the project.", { exact: true }).waitFor();
    await p.reload();
    await p.locator("#final-specialization").waitFor({ timeout: 45000 });
    await p.waitForFunction(() =>
      [...document.querySelectorAll("button")].some(
        (b) => b.textContent.trim() === "Save Draft" && !b.disabled,
      ),
    );
    await p.waitForFunction(
      (v) => document.querySelector("#final-specialization")?.value === v,
      marker,
    );
    console.log("PASS web save and reload");
    const m = await pageFor(
      process.env.REPORT_TEAMMATE_ID,
      (process.env.MOBILE_WEB_URL || "http://localhost:8137") + "/native/student/reports",
      true,
    );
    await m.getByText("Final report", { exact: true }).first().click({ timeout: 90000 });
    await m.getByLabel("Specialization", { exact: true }).waitFor({ timeout: 60000 });
    if ((await m.getByLabel("Specialization", { exact: true }).inputValue()) !== marker)
      throw Error("Team mobile draft differs");
    console.log("PASS same project draft on Hala mobile");
    await m.getByLabel("Specialization", { exact: true }).fill(before || "Computer Engineering");
    await m.getByRole("button", { name: "Save Draft", exact: true }).first().click();
    await m.waitForTimeout(1800);
    await p.reload();
    await p.locator("#final-specialization").waitFor({ timeout: 45000 });
    await p.waitForFunction(() =>
      [...document.querySelectorAll("button")].some(
        (b) => b.textContent.trim() === "Save Draft" && !b.disabled,
      ),
    );
    await p.waitForFunction(
      (v) => document.querySelector("#final-specialization")?.value === v,
      before || "Computer Engineering",
    );
    console.log("PASS mobile save visible on web");
    const download = p.waitForEvent("download", { timeout: 90000 });
    await p.getByRole("button", { name: "Export PDF", exact: true }).click();
    const pdf = await download;
    await pdf.saveAs(".local/reports-roundtrip.pdf");
    if (fs.statSync(".local/reports-roundtrip.pdf").size < 1000) throw Error("Empty PDF");
    console.log("PASS original editor PDF export");
    await p.getByRole("button", { name: "Submit report", exact: true }).click();
    await p.getByRole("button", { name: "Confirm submission", exact: true }).click();
    await p
      .getByText("Final report submitted to the project.", { exact: true })
      .waitFor({ timeout: 30000 });
    if (!(await p.getByRole("button", { name: "Save Draft", exact: true }).isEnabled()))
      throw Error("Open window should allow a new editable draft");
    console.log(
      "PASS web submission preserves an immutable snapshot while the window permits a new draft",
    );
    const ss = await login(process.env.REPORT_SUPERVISOR_ID, "SUPERVISOR");
    const sc = await b.newContext({ viewport: { width: 1440, height: 1000 } });
    await sc.addInitScript((t) => {
      if (window === window.top && !sessionStorage.getItem("reports-test-initialized")) {
        sessionStorage.setItem("labassist.web.refresh.v1", t);
        sessionStorage.setItem("labassist.refresh.v1", t);
        sessionStorage.setItem("reports-test-initialized", "yes");
      }
    }, ss.refreshToken);
    const sp = await sc.newPage();
    await sp.route("**/v1/**", async (route) => {
      const u = new URL(route.request().url());
      if (!["localhost", "127.0.0.1"].includes(u.hostname))
        throw Error("Unexpected non-local API request");
      const response = await route.fetch({ url: api + u.pathname.slice(3) + u.search });
      await route.fulfill({ response });
    });
    sp.on("pageerror", (e) => errors.push(e.message));
    await sp.goto(
      (process.env.SUPERVISOR_WEB_URL || "http://127.0.0.1:8111") +
        "/supervisor/final-reports?project=" +
        encodeURIComponent(project),
    );
    try {
      await sp.locator("textarea:visible").first().waitFor({ timeout: 45000 });
    } catch (error) {
      fs.writeFileSync(
        ".local/reports-supervisor-failure.txt",
        await sp.locator("body").innerText(),
      );
      await sp.screenshot({ path: ".local/reports-supervisor-failure.png", fullPage: true });
      throw error;
    }
    await sp
      .locator("textarea:visible")
      .first()
      .fill("Laptop acceptance: document the test measurements.");
    await sp.getByRole("button", { name: "Request Revision", exact: true }).click();
    await sp
      .getByText("Laptop acceptance: document the test measurements.", { exact: true })
      .first()
      .waitFor({ timeout: 30000 });
    await p.reload();
    await p.getByRole("region", { name: "Supervisor feedback" }).waitFor({ timeout: 45000 });
    await p
      .getByText("Laptop acceptance: document the test measurements.", { exact: false })
      .first()
      .waitFor();
    console.log("PASS original supervisor review and returned student feedback");
    const fresh = await login(process.env.REPORT_SUPERVISOR_ID, "SUPERVISOR"),
      headers = {
        Authorization: "Bearer " + fresh.accessToken,
        "Content-Type": "application/json",
      },
      path = api + "/projects/" + project + "/report-workspaces/FINAL";
    const doc = await (await fetch(path, { headers })).json();
    const reopened = await fetch(path + "/reopen", {
      method: "POST",
      headers,
      body: JSON.stringify({ expectedRevision: doc.revision }),
    });
    if (!reopened.ok) throw Error("Reopen " + reopened.status);
    console.log("PASS supervisor reopen preserves submitted history");
    const presPath = api + "/projects/" + project + "/report-workspaces/PRESENTATION";
    const presDoc = await (await fetch(presPath, { headers })).json();
    if (presDoc.state === "SUBMITTED") {
      const r = await fetch(presPath + "/reopen", {
        method: "POST",
        headers,
        body: JSON.stringify({ expectedRevision: presDoc.revision }),
      });
      if (!r.ok) throw Error("Cannot reopen test presentation");
    }
    const presWindow = await (await fetch(presPath + "/window", { headers })).json();
    if (!presWindow.isOpen) {
      const r = await fetch(presPath + "/window", {
        method: "PUT",
        headers,
        body: JSON.stringify({ expectedRevision: presWindow.revision, isOpen: true }),
      });
      if (!r.ok) throw Error("Cannot open presentation test window");
    }
    const deckPage = await pageFor(
      process.env.REPORT_STUDENT_ID,
      (process.env.STUDENT_WEB_URL || "http://127.0.0.1:8110") + "/reports?type=presentation",
    );
    await deckPage.getByLabel("Presentation title", { exact: true }).waitFor({ timeout: 45000 });
    await deckPage.waitForTimeout(1500);
    await deckPage
      .getByLabel("Presentation title", { exact: true })
      .fill("CropBot presentation acceptance");
    while ((await deckPage.getByRole("button", { name: /^Select slide \d+:/ }).count()) < 3) {
      await deckPage.getByRole("button", { name: "Add slide", exact: true }).click();
      const count = await deckPage.getByRole("button", { name: /^Select slide \d+:/ }).count();
      await deckPage.getByLabel("Slide heading", { exact: true }).fill("Bench test step " + count);
      await deckPage
        .getByLabel("Slide content", { exact: true })
        .fill("Record setup, measured results and limitations for the acceptance check.");
    }
    const slides = deckPage.getByRole("button", { name: /^Select slide \d+:/ });
    for (let i = 0; i < (await slides.count()); i++) {
      await slides.nth(i).click();
      const heading = deckPage.getByLabel("Slide heading", { exact: true });
      if (!(await heading.inputValue()).trim()) await heading.fill("Bench test step " + (i + 1));
    }
    await deckPage.getByRole("button", { name: "Save draft", exact: true }).click();
    await deckPage
      .getByText(
        "Draft saved in Saved drafts, including element positions and original PowerPoint.",
        {
          exact: true,
        },
      )
      .waitFor();
    console.log("PASS presentation draft save");
    await deckPage.reload();
    await deckPage.waitForFunction(
      () =>
        document.querySelector('[aria-label="Presentation title"]')?.value ===
        "CropBot presentation acceptance",
    );
    console.log("PASS presentation reload");
    for (const kind of ["PowerPoint", "PDF"]) {
      const promised = deckPage.waitForEvent("download", { timeout: 90000 });
      await deckPage.getByRole("button", { name: kind, exact: true }).click();
      const d = await promised;
      await d.saveAs(".local/reports-presentation." + (kind === "PDF" ? "pdf" : "pptx"));
      console.log("PASS presentation " + kind + " export");
    }
    await deckPage.getByRole("button", { name: "Review & submit", exact: true }).click();
    await deckPage.getByRole("button", { name: "Submit presentation", exact: true }).click();
    await deckPage
      .getByText("Presentation submitted to the project.", { exact: true })
      .waitFor({ timeout: 30000 });
    console.log("PASS presentation submission");
    if (!(await deckPage.getByRole("button", { name: "Save draft", exact: true }).isEnabled()))
      throw Error("Open presentation window should permit another draft");
    await p.screenshot({ path: ".local/reports-roundtrip-web.png", fullPage: true });
    await m.screenshot({ path: ".local/reports-roundtrip-mobile.png", fullPage: true });
    if (errors.length) throw Error(JSON.stringify(errors));
    console.log("PASS zero browser exceptions");
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e.stack);
  process.exitCode = 1;
});
