const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  { chromium } = require(path.resolve("node_modules/playwright"));
if (
  process.env.DISPOSABLE_TEST !== "yes" ||
  !process.env.TEST_DATABASE_URL ||
  !new URL(process.env.TEST_DATABASE_URL).pathname.endsWith("_test") ||
  !["127.0.0.1", "localhost"].includes(new URL(process.env.TEST_DATABASE_URL).hostname)
)
  throw Error("Explicit local disposable test database required");
const api = "http://127.0.0.1:3198/v1",
  web = "http://127.0.0.1:8110",
  mobile = "http://localhost:8112";
(async () => {
  const { users } = JSON.parse(fs.readFileSync(".local/sprint2-e2e-fixtures.json")),
    stamp = Date.now(),
    steps = [],
    errors = [];
  async function login(key) {
    const u = users[key],
      r = await fetch(api + "/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: u.role, identifier: u.identifier, password: u.password }),
      });
    assert.equal(r.status, 201);
    const s = await r.json();
    assert.equal(s.account.id, u.id);
    return s;
  }
  const a = await login("student1"),
    b = await login("student2");
  const get = async (s, p) => {
    const current = await login(s.account.id === users.student1.id ? "student1" : "student2");
    const r = await fetch(api + p, { headers: { Authorization: "Bearer " + current.accessToken } });
    assert.equal(r.status, 200);
    return r.json();
  };
  const project = await get(a, "/projects/mine"),
    base = await get(a, "/projects/" + project.id + "/finance");
  assert.equal(base.projectId, project.id);
  const spent = Number(base.budget.spent),
    partName = "Cross-client resistor " + stamp,
    webTask = "Web task " + stamp,
    phoneTask = "Mobile task " + stamp,
    issueName = "Cross-client issue " + stamp;
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
    headless: true,
  });
  let page, phone;
  async function open(session, kind, url) {
    const ctx = await browser.newContext({
      viewport: kind === "mobile" ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
    });
    await ctx.addInitScript(
      ({ key, token }) => {
        if (!sessionStorage.getItem(key)) sessionStorage.setItem(key, token);
      },
      {
        key: kind === "mobile" ? "labassist.refresh.v1" : "labassist.web.refresh.v1",
        token: session.refreshToken,
      },
    );
    const p = await ctx.newPage();
    p.setDefaultTimeout(60000);
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(url, { waitUntil: "domcontentloaded", timeout: 180000 });
    return p;
  }
  const response = (p, suffix, method) =>
    p.waitForResponse(
      (r) =>
        r.url() === api + "/projects/" + project.id + suffix && r.request().method() === method,
    );
  try {
    page = await open(a, "web", web + "/team");
    await page.getByRole("button", { name: "Add Task", exact: true }).click();
    await page.getByLabel("Task title", { exact: true }).fill(webTask);
    let saved = response(page, "/tasks", "POST");
    await page.getByRole("dialog").getByRole("button", { name: "Add Task", exact: true }).click();
    assert.equal((await saved).status(), 201);
    steps.push("web creates an own task through API");
    phone = await open(b, "mobile", mobile + "/native/student/team");
    await phone.getByText(webTask, { exact: false }).first().waitFor();
    assert.ok(await phone.getByRole("checkbox").filter({ hasText: webTask }).last().isDisabled());
    await phone.getByLabel("Task title", { exact: true }).fill(phoneTask);
    saved = response(phone, "/tasks", "POST");
    await phone.getByRole("button", { name: "Save task", exact: true }).click();
    assert.equal((await saved).status(), 201);
    await phone.getByText("Task added.", { exact: true }).waitFor();
    const before = (await get(b, "/projects/mine")).tasks.find((t) => t.title === phoneTask);
    assert.ok(before);
    saved = response(phone, "/tasks/" + before.id, "PATCH");
    await phone.getByRole("checkbox").filter({ hasText: phoneTask }).last().click();
    assert.equal((await saved).status(), 200);
    assert.equal(
      (await get(a, "/projects/mine")).tasks.find((t) => t.id === before.id).status,
      "DONE",
    );
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByText(phoneTask, { exact: true }).first().waitFor();
    steps.push(
      "mobile sees teammate task, cannot change it, creates/completes own task and web sees it",
    );
    await phone.goto(mobile + "/native/student/project", { waitUntil: "domcontentloaded" });
    await phone.getByLabel("Issue description", { exact: true }).fill(issueName);
    saved = response(phone, "/issues", "POST");
    await phone.getByRole("button", { name: "Add issue", exact: true }).last().click();
    assert.equal((await saved).status(), 201);
    const issue = (await get(b, "/projects/mine")).issues.find((i) => i.title === issueName);
    assert.ok(issue);
    await phone.getByRole("button", { name: "Edit issue", exact: true }).last().click();
    await phone.getByRole("radio", { name: "Resolved", exact: true }).click();
    assert.ok(await phone.getByRole("button", { name: "Save issue", exact: true }).isDisabled());
    await phone.getByLabel("Resolution", { exact: true }).fill("Cable replaced");
    saved = response(phone, "/issues/" + issue.id, "PATCH");
    await phone.getByRole("button", { name: "Save issue", exact: true }).click();
    assert.equal((await saved).status(), 200);
    assert.equal(
      (await get(a, "/projects/mine")).issues.find((i) => i.id === issue.id).resolution,
      "Cable replaced",
    );
    steps.push("mobile issue resolution requires explanation and persists across accounts");
    await page.goto(web + "/project?tab=components", { waitUntil: "domcontentloaded" });
    assert.equal(await page.getByLabel("Receipt file", { exact: true }).count(), 0);
    await page.getByLabel("Part name", { exact: true }).fill(partName);
    await page.getByLabel("Required quantity", { exact: true }).fill("2");
    await page.getByLabel("Estimated unit price (optional)", { exact: true }).fill("4.00");
    saved = response(page, "/bom", "POST");
    await page.getByRole("button", { name: "Save part", exact: true }).click();
    assert.equal((await saved).status(), 201);
    await phone.goto(mobile + "/native/student/parts", { waitUntil: "domcontentloaded" });
    await phone.getByRole("radio", { name: partName, exact: true }).click();
    await phone.getByLabel("Purchase quantity", { exact: true }).fill("2");
    await phone.getByLabel("Actual unit price", { exact: true }).fill("3.50");
    await phone.getByLabel("Seller (optional)", { exact: true }).fill("Test supplier");
    saved = response(phone, "/expenses", "POST");
    await phone.getByRole("button", { name: "Save purchase", exact: true }).click();
    assert.equal((await saved).status(), 201);
    await phone.getByText("Purchase recorded.", { exact: true }).waitFor();
    let f = await get(a, "/projects/" + project.id + "/finance");
    assert.equal(Number(f.budget.spent), spent + 7);
    const part = f.bom.find((p) => p.name === partName),
      expense = f.expenses.find((e) => e.lines.some((l) => l.label === partName));
    assert.equal(part.acquiredQuantity, 2);
    assert.equal(part.missingQuantity, 0);
    assert.ok(expense);
    steps.push(
      "web adds a BOM part; teammate mobile purchase updates shared spending and readiness",
    );
    await page.reload({ waitUntil: "domcontentloaded" });
    const row = page
      .locator("article")
      .filter({ has: page.getByRole("heading", { name: partName, exact: true }) })
      .first();
    await row.getByRole("button", { name: "Edit part", exact: true }).click();
    await page.getByLabel("Still needed", { exact: true }).uncheck();
    await page.getByLabel("Reason", { exact: true }).fill("Replaced in design");
    saved = response(page, "/bom/" + part.id, "PATCH");
    await page.getByRole("button", { name: "Save part", exact: true }).click();
    assert.equal((await saved).status(), 200);
    await phone.reload({ waitUntil: "domcontentloaded" });
    await phone.getByText("Replaced in design", { exact: true }).waitFor();
    await phone.getByRole("button", { name: "Void expense", exact: true }).first().click();
    await phone.getByLabel("Cancellation reason", { exact: true }).fill("Returned to supplier");
    saved = response(phone, "/expenses/" + expense.id + "/void", "POST");
    await phone.getByRole("button", { name: "Confirm cancellation", exact: true }).click();
    assert.equal((await saved).status(), 200);
    f = await get(a, "/projects/" + project.id + "/finance");
    assert.equal(Number(f.budget.spent), spent);
    assert.equal(f.expenses.find((e) => e.id === expense.id).status, "VOIDED");
    assert.equal(f.bom.find((p) => p.id === part.id).acquiredQuantity, 0);
    assert.equal(f.bom.find((p) => p.id === part.id).isNeeded, false);
    steps.push(
      "web not-needed change appears in mobile; mobile void restores budget while preserving expense history",
    );
    assert.deepEqual(errors, []);
    fs.writeFileSync(
      ".local/sprint2-cross-client-results.json",
      JSON.stringify({ passed: true, steps, errors }, null, 2),
    );
    console.log(JSON.stringify({ passed: true, steps }));
  } catch (e) {
    for (const [name, p] of [
      ["web", page],
      ["mobile", phone],
    ])
      if (p) {
        await p
          .screenshot({ path: ".local/sprint2-cross-" + name + "-failure.png", fullPage: true })
          .catch(() => {});
        fs.writeFileSync(
          ".local/sprint2-cross-" + name + "-failure.html",
          await p.content().catch(() => ""),
        );
      }
    throw e;
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
