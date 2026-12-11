// Run from the repository root with REPORT_SUPERVISOR_ID and REPORT_TEST_PASSWORD.
// Window writes are intercepted: the test never changes real submission settings.
const { chromium } = require("../node_modules/playwright");
(async () => {
  const auth = await fetch("http://127.0.0.1:3100/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      role: "SUPERVISOR",
      identifier: process.env.REPORT_SUPERVISOR_ID,
      password: process.env.REPORT_TEST_PASSWORD,
    }),
  }).then((r) => r.json());
  if (!auth.refreshToken) throw Error("Login failed");
  const b = await chromium.launch({
    executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
    headless: true,
  });
  try {
    const c = await b.newContext({ viewport: { width: 390, height: 844 } });
    await c.addInitScript((t) => {
      if (window === top && sessionStorage) sessionStorage.setItem("labassist.refresh.v1", t);
    }, auth.refreshToken);
    const p = await c.newPage();
    const windows = new Map(),
      writes = [],
      errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.route("**/v1/projects/*/report-workspaces/*/window", async (r) => {
      const key = r.request().url();
      const state = windows.get(key) || { revision: 17, isOpen: false, closesAt: null };
      if (r.request().method() === "PUT") {
        const input = r.request().postDataJSON();
        if (input.expectedRevision !== state.revision) throw Error("Stale revision sent");
        writes.push({ url: key, ...input });
        const next = { ...state, revision: state.revision + 1, isOpen: input.isOpen };
        windows.set(key, next);
        return r.fulfill({ json: { revision: next.revision } });
      }
      return r.fulfill({ json: state });
    });
    await p.route(/\/v1\/projects\/[^/]+\/report-workspaces\/(FINAL|PRESENTATION)$/, (r) =>
      r.request().method() === "GET" ? r.fulfill({ json: {} }) : r.continue(),
    );
    await p.goto("http://127.0.0.1:8140/native/supervisor/reports");
    await p.getByRole("button", { name: "Final report", exact: true }).click();
    await p.getByRole("button", { name: /Project group:/ }).waitFor({ timeout: 60000 });
    await p.getByRole("button", { name: "Open submissions", exact: true }).waitFor();
    if (!(await p.getByText(/No final report PDF has been submitted/).count()))
      throw Error("Empty group missing explanation");
    await p.getByRole("button", { name: "Open submissions", exact: true }).click();
    await p.getByRole("button", { name: "Close submissions", exact: true }).waitFor();
    await p.getByRole("button", { name: "Close submissions", exact: true }).click();
    await p.getByRole("button", { name: "Open submissions", exact: true }).waitFor();
    if (writes.length !== 2 || writes[0].isOpen !== true || writes[1].isOpen !== false)
      throw Error("Window toggles incorrect");
    console.log(
      "PASS no-submission group has functional open/close controls, fresh revisions; writes intercepted",
    );
    await p.getByRole("button", { name: /Project group:/ }).click();
    const groups = await p.getByRole("radio").allTextContents();
    console.log("Groups in current semester:", groups.length);
    if (groups.length > 1) {
      const name = groups[1];
      await p.getByRole("radio").nth(1).click();
      await p.getByRole("button", { name: "Presentation", exact: true }).click();
      await p
        .getByRole("button", { name: "Project group: " + name, exact: true })
        .waitFor({ timeout: 30000 });
      console.log("PASS group selection retained when switching to presentation");
    } else await p.getByRole("radio").first().click();
    await p.screenshot({ path: ".local/mobile-submission-controls.png" });
    if (errors.length) throw Error(errors.join(";"));
    console.log("ERRORS []");
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
