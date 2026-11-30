const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  { chromium } = require(path.resolve("node_modules/playwright"));
if (
  process.env.DISPOSABLE_TEST !== "yes" ||
  !process.env.TEST_DATABASE_URL ||
  !new URL(process.env.TEST_DATABASE_URL).pathname.endsWith("_test") ||
  !["localhost", "127.0.0.1"].includes(new URL(process.env.TEST_DATABASE_URL).hostname)
)
  throw Error("Explicit disposable local database required");
const api = "http://127.0.0.1:3198/v1";
(async () => {
  const { users } = JSON.parse(fs.readFileSync(".local/sprint2-e2e-fixtures.json"));
  async function login(key) {
    const u = users[key],
      r = await fetch(api + "/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: u.role, identifier: u.identifier, password: u.password }),
      });
    assert.equal(r.status, 201);
    return r.json();
  }
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
    headless: true,
  });
  const steps = [],
    errors = [];
  let web, phone;
  async function open(key, mobile) {
    const s = await login(key),
      ctx = await browser.newContext({
        viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
      });
    await ctx.addInitScript(
      ({ key, token }) => {
        if (!sessionStorage.getItem(key)) sessionStorage.setItem(key, token);
      },
      { key: mobile ? "labassist.refresh.v1" : "labassist.web.refresh.v1", token: s.refreshToken },
    );
    const p = await ctx.newPage();
    p.setDefaultTimeout(60000);
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(
      mobile
        ? "http://localhost:8112/native/student/parts"
        : "http://127.0.0.1:8110/project?tab=components",
      { waitUntil: "domcontentloaded", timeout: 180000 },
    );
    await p.getByLabel("Budget amount", { exact: true }).waitFor();
    return p;
  }
  async function budget() {
    const s = await login("student1"),
      r = await fetch(api + "/projects/mine", {
        headers: { Authorization: "Bearer " + s.accessToken },
      });
    assert.equal(r.status, 200);
    const p = await r.json();
    const f = await fetch(api + "/projects/" + p.id + "/finance", {
      headers: { Authorization: "Bearer " + s.accessToken },
    });
    assert.equal(f.status, 200);
    return (await f.json()).budget;
  }
  async function save(p, value, status) {
    await p.getByLabel("Budget amount", { exact: true }).fill(value);
    const response = p.waitForResponse(
      (r) => r.url().endsWith("/budget") && r.request().method() === "PUT",
    );
    await p.getByRole("button", { name: "Save budget", exact: true }).click();
    assert.equal((await response).status(), status);
  }
  try {
    web = await open("student1", false);
    phone = await open("student2", true);
    await save(web, "12000", 200);
    await web.getByText("Budget saved.", { exact: true }).waitFor();
    await save(phone, "13000", 409);
    await phone.getByText("This item changed. Reload before retrying.", { exact: true }).waitFor();
    assert.equal(await phone.getByLabel("Budget amount", { exact: true }).inputValue(), "13000");
    assert.equal(Number((await budget()).amount), 12000);
    steps.push("mobile stale budget save is rejected and typed amount is retained");
    await phone.getByRole("button", { name: "Reload finances", exact: true }).click();
    await phone.waitForFunction(
      () => document.querySelector('input[aria-label="Budget amount"]')?.value === "12000.00",
    );
    await save(phone, "13000", 200);
    await phone.getByText("Budget saved.", { exact: true }).waitFor();
    await save(web, "14000", 409);
    await web.getByRole("button", { name: "Reload finances", exact: true }).click();
    await web.waitForFunction(
      () => document.querySelector('input[aria-label="Budget amount"]')?.value === "13000.00",
    );
    assert.equal(Number((await budget()).amount), 13000);
    steps.push("web stale save is also rejected and explicit reload restores current budget");
    await phone.context().setOffline(true);
    await phone.getByLabel("Budget amount", { exact: true }).fill("15000");
    await phone.getByRole("button", { name: "Save budget", exact: true }).click();
    await phone
      .getByText("Could not save or reload. Your input is preserved.", { exact: true })
      .waitFor();
    assert.equal(await phone.getByLabel("Budget amount", { exact: true }).inputValue(), "15000");
    await phone.context().setOffline(false);
    assert.equal(Number((await budget()).amount), 13000);
    await phone.getByRole("button", { name: "Reload finances", exact: true }).click();
    await phone.waitForFunction(
      () => document.querySelector('input[aria-label="Budget amount"]')?.value === "13000.00",
    );
    steps.push("offline save preserves typed input, writes nothing, and recovers after reconnect");
    assert.deepEqual(errors, []);
    fs.writeFileSync(
      ".local/sprint2-conflicts-results.json",
      JSON.stringify({ passed: true, steps, errors }, null, 2),
    );
    console.log(JSON.stringify({ passed: true, steps }));
  } catch (e) {
    for (const [name, p] of [
      ["web", web],
      ["mobile", phone],
    ])
      if (p)
        await p
          .screenshot({ path: ".local/sprint2-conflict-" + name + ".png", fullPage: true })
          .catch(() => {});
    throw e;
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
