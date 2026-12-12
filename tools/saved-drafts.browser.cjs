// Requires the local API/student portal and DRAFT_TEST_EMAIL / DRAFT_TEST_PASSWORD.
// Workspace mutations are intercepted; database persistence is covered by API integration tests.
require("fs").mkdirSync(".local", { recursive: true });
const { chromium } = require("../node_modules/playwright");
(async () => {
  const login = await fetch("http://127.0.0.1:3100/v1/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      role: "STUDENT",
      identifier: process.env.DRAFT_TEST_EMAIL,
      password: process.env.DRAFT_TEST_PASSWORD,
    }),
  });
  const auth = await login.json();
  if (!auth.refreshToken) throw Error("Login failed");
  const browser = await chromium.launch({
    executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
    headless: true,
  });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1450, height: 1000 } });
    await ctx.addInitScript((t) => {
      if (location.origin === "http://127.0.0.1:8080" && !sessionStorage.getItem("draft-init")) {
        sessionStorage.setItem("labassist.web.refresh.v1", t);
        sessionStorage.setItem("draft-init", "1");
      }
    }, auth.refreshToken);
    const page = await ctx.newPage();
    for (const kind of ["PRESENTATION", "FINAL"]) {
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      let content =
        kind === "PRESENTATION"
          ? {
              title: "Draft verification",
              theme: "sage",
              status: "Draft",
              imported: {
                package: "UEs=",
                name: "Previous upload.pptx",
                width: 960,
                height: 540,
                warnings: [],
              },
              slides: [
                {
                  id: "s",
                  layout: "cover",
                  title: "My first idea",
                  body: "Saved content",
                  kicker: "",
                  caption: "",
                  notes: "",
                  objects: [
                    {
                      id: "t",
                      kind: "text",
                      text: "My first idea",
                      x: 60,
                      y: 60,
                      w: 600,
                      h: 80,
                      size: 36,
                    },
                  ],
                },
              ],
            }
          : {
              meta: {
                title: "Draft verification",
                department: "Computer Engineering",
                specialization: "Computer",
                supervisor: "Dr. Ashraf",
                date: "2026-12-05",
                students: [
                  { name: "Noor Owaissi", number: "12217844" },
                  { name: "Hala Awwad", number: "12217669" },
                ],
              },
              sections: [
                {
                  id: "abstract",
                  title: "Abstract",
                  blocks: [{ id: "a", kind: "paragraph", text: "First saved report idea" }],
                },
              ],
            };
      let revision = 1,
        rows = [];
      const headers = {
        "access-control-allow-origin": "http://127.0.0.1:8080",
        "access-control-allow-credentials": "true",
      };
      const doc = () => ({
        id: "verification",
        revision,
        state: "DRAFT",
        content,
        submissions: [],
        savedAt: new Date().toISOString(),
      });
      await page.route("**/v1/projects/*/report-workspaces/" + kind + "**", async (route) => {
        const req = route.request(),
          path = new URL(req.url()).pathname;
        let result;
        if (path.endsWith("/window")) result = { revision: 0, isOpen: true, closesAt: null };
        else if (path.endsWith("/drafts")) result = rows.map(({ content, ...r }) => r);
        else if (path.endsWith("/restore")) {
          const row = rows.find((r) => r.id === req.postDataJSON().versionId);
          content = structuredClone(row.content);
          revision++;
          result = doc();
        } else if (req.method() === "PUT") {
          const data = req.postDataJSON();
          content = data.content;
          revision++;
          if (data.draftName)
            rows.unshift({
              id: crypto.randomUUID(),
              name: data.draftName,
              savedAt: new Date().toISOString(),
              content: structuredClone(content),
            });
          result = doc();
        } else result = doc();
        await route.fulfill({ headers, json: result });
      });
      // Any unexpected content write is blocked: only authentication can reach the real API.
      await page.route("**/v1/projects/*/report-files**", (r) =>
        r.request().method() === "GET"
          ? r.continue()
          : r.fulfill({
              status: 500,
              headers,
              json: { message: "Unexpected asset write blocked" },
            }),
      );
      await page.goto(
        "http://127.0.0.1:8080/reports?type=" + (kind === "FINAL" ? "final" : "presentation"),
      );
      const save = page.getByRole("button", {
        name: kind === "FINAL" ? "Save Draft" : "Save draft",
        exact: true,
      });
      await save.waitFor({ timeout: 60000 });
      if (kind === "PRESENTATION") {
        const gallery = page.getByRole("button", { name: "Explore templates", exact: true });
        if (!(await gallery.isEnabled())) throw Error("Imported deck locks gallery");
        await gallery.click();
        await page.getByRole("button", { name: "Apply Quiet Margin", exact: true }).click();
      }
      await save.click();
      await page.getByRole("button", { name: "Saved drafts", exact: true }).click();
      await page
        .getByRole("dialog")
        .getByText("Draft verification", { exact: true })
        .first()
        .waitFor();
      await page.keyboard.press("Escape");
      const savedCount = rows.length;
      await page.getByRole("button", { name: "Start new", exact: true }).click();
      await page.getByRole("button", { name: "Start new without saving", exact: true }).click();
      await page.waitForTimeout(500);
      if (kind === "FINAL" && content.sections.some((s) => s.blocks.length))
        throw Error("Final did not clear");
      if (kind === "PRESENTATION" && content.slides.some((s) => s.title === "My first idea"))
        throw Error("Deck did not clear");
      await page.getByRole("button", { name: "Saved drafts", exact: true }).click();
      await page.getByRole("button", { name: "Open draft", exact: true }).first().click();
      await page.getByRole("button", { name: "Confirm open draft", exact: true }).click();
      await page.waitForTimeout(500);
      if (rows.length !== savedCount) throw Error("Opening/reset added a saved copy");
      if (kind === "FINAL" && !JSON.stringify(content).includes("First saved report idea"))
        throw Error("Report draft lost");
      if (kind === "PRESENTATION" && !JSON.stringify(content).includes("My first idea"))
        throw Error("Presentation draft lost");
      await page.screenshot({ path: ".local/saved-drafts-" + kind + ".png" });
      if (errors.length) throw Error(errors.join(";"));
      console.log(
        "PASS " +
          kind +
          ": Save Draft, separate library, start without save, reopen without a saved duplicate preserves content, no operational writes",
      );
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.stack);
  process.exitCode = 1;
});
