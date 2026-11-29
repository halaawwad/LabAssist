const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { createRequire } = require("node:module");
const { chromium } = createRequire(path.resolve(__dirname, "../../../../mobile/package.json"))(
  "playwright",
);
async function main() {
  const web = process.env.WEB_E2E_URL,
    mobile = process.env.MOBILE_E2E_URL;
  for (const url of [web, mobile])
    assert.match(
      url || "",
      /^http:\/\/(127\.0\.0\.1|localhost):\d+$/,
      "Explicit local test UI URL required",
    );
  const users = JSON.parse(fs.readFileSync(process.env.AUTH_USERS_FILE, "utf8"));
  const user = users[0],
    browser = await chromium.launch({
      headless: true,
      ...(process.env.BROWSER_EXECUTABLE ? { executablePath: process.env.BROWSER_EXECUTABLE } : {}),
    });
  const results = [],
    errors = [],
    contexts = [];
  try {
    async function create(kind) {
      const context = await browser.newContext({
        viewport: kind === "web" ? { width: 1440, height: 1000 } : { width: 390, height: 844 },
      });
      contexts.push(context);
      const page = await context.newPage();
      page.setDefaultTimeout(45000);
      page.on("pageerror", (e) => errors.push({ kind, message: e.message }));
      return { kind, context, page, base: kind === "web" ? web : mobile };
    }
    async function login(f) {
      const began = Date.now();
      await f.page.goto(f.base + (f.kind === "web" ? "/login" : "/native/login"), {
        waitUntil: "domcontentloaded",
        timeout: 150000,
      });
      await f.page
        .getByLabel(f.kind === "web" ? "University email" : "Account", { exact: true })
        .fill(user.identifier);
      await f.page.getByLabel("Password", { exact: true }).fill(user.password);
      await f.page.getByRole("button", { name: "Log in", exact: true }).click();
      await f.page.waitForURL((url) => !url.pathname.endsWith("/login"));
      await ready(f);
      results.push({ kind: f.kind, step: "interactive login", elapsedMs: Date.now() - began });
    }
    async function ready(f) {
      await (
        f.kind === "web"
          ? f.page.getByText("Dashboard", { exact: true }).first()
          : f.page.getByRole("tab", { name: "More", exact: true })
      ).waitFor();
    }
    const frames = await Promise.all([
      create("web"),
      create("web"),
      create("mobile"),
      create("mobile"),
    ]);
    // Independent browser contexts share one account: each must receive its own session.
    await Promise.all(frames.map(login));
    const readRefresh = (f) =>
      f.page.evaluate(
        (key) => sessionStorage.getItem(key),
        f.kind === "web" ? "labassist.web.refresh.v1" : "labassist.refresh.v1",
      );
    const tokens = await Promise.all(frames.map(readRefresh));
    assert.equal(new Set(tokens).size, 4, "Each device must get independent refresh material");
    for (const f of frames) {
      const began = Date.now();
      await f.page.reload({ waitUntil: "domcontentloaded" });
      await ready(f);
      results.push({ kind: f.kind, step: "restore while loaded", elapsedMs: Date.now() - began });
      // Interact with a real navigation control while k6 is active.
      if (f.kind === "web") await f.page.getByText("My Project", { exact: true }).first().click();
      else await f.page.getByRole("tab", { name: "Project", exact: true }).click();
      await f.page.waitForTimeout(250);
    }
    for (const f of [frames[0], frames[2]]) {
      const before = await readRefresh(f);
      const reject = (route) => route.abort("internetdisconnected");
      await f.context.route("**/v1/auth/**", reject);
      await f.page.goto(f.base + (f.kind === "web" ? "/" : "/"), { waitUntil: "domcontentloaded" });
      await f.page.getByRole("button", { name: "Retry", exact: true }).waitFor();
      assert.equal(await readRefresh(f), before, "Offline restore preserves credentials");
      await f.context.unroute("**/v1/auth/**", reject);
      await f.page.getByRole("button", { name: "Retry", exact: true }).click();
      await ready(f);
      results.push({ kind: f.kind, step: "offline retry", passed: true });
    }
    for (const index of [0, 2]) {
      const f = frames[index],
        other = frames[index + 1];
      if (f.kind === "mobile") await f.page.getByRole("tab", { name: "More", exact: true }).click();
      await f.page.getByRole("button", { name: "Log out", exact: true }).click();
      await f.page.waitForURL((url) => url.pathname.endsWith("/login"));
      await other.page.reload({ waitUntil: "domcontentloaded" });
      await ready(other);
      assert.equal(await readRefresh(f), null, "Logged-out device clears local credentials");
      assert.ok(await readRefresh(other), "Other device keeps its own refresh credential");
      results.push({ kind: f.kind, step: "logout isolates devices", passed: true });
    }
    for (const f of [frames[0], frames[2]]) {
      const reject = (route) => route.abort("internetdisconnected");
      await f.context.route("**/v1/auth/login", reject);
      await f.page
        .getByLabel(f.kind === "web" ? "University email" : "Account", { exact: true })
        .fill(user.identifier);
      await f.page.getByLabel("Password", { exact: true }).fill(user.password);
      await f.page.getByRole("button", { name: "Log in", exact: true }).click();
      await f.page.getByRole("alert").waitFor();
      assert.equal(await readRefresh(f), null, "Interrupted login stores no incomplete session");
      await f.context.unroute("**/v1/auth/login", reject);
      await f.page.getByRole("button", { name: "Log in", exact: true }).click();
      await ready(f);
      results.push({ kind: f.kind, step: "interrupted login retry", passed: true });
    }
    await Promise.all(
      [frames[0], frames[2]].map(async (f) => {
        if (f.kind === "mobile")
          await f.page.getByRole("tab", { name: "More", exact: true }).click();
        await f.page.getByRole("button", { name: "Log out", exact: true }).click();
        await f.page.waitForURL((url) => url.pathname.endsWith("/login"));
        const pending = [];
        const stall = (route) => {
          pending.push(route);
        };
        await f.context.route("**/v1/auth/login", stall);
        await f.page
          .getByLabel(f.kind === "web" ? "University email" : "Account", { exact: true })
          .fill(user.identifier);
        await f.page.getByLabel("Password", { exact: true }).fill(user.password);
        const began = Date.now();
        await f.page.getByRole("button", { name: "Log in", exact: true }).click();
        await f.page.getByRole("alert").waitFor({ timeout: 25000 });
        const elapsedMs = Date.now() - began;
        assert.ok(
          elapsedMs >= 14000 && elapsedMs < 25000,
          "Stalled login must end with the client timeout",
        );
        assert.equal(await readRefresh(f), null, "Timeout must not store a partial session");
        assert.equal(
          await f.page.getByLabel("Password", { exact: true }).inputValue(),
          user.password,
          "Retry preserves the entered password",
        );
        for (const route of pending) await route.abort("timedout").catch(() => {});
        await f.context.unroute("**/v1/auth/login", stall);
        await f.page.getByRole("button", { name: "Log in", exact: true }).click();
        await ready(f);
        results.push({
          kind: f.kind,
          step: "15-second timeout and manual retry",
          elapsedMs,
          passed: true,
        });
      }),
    );
    assert.deepEqual(errors, [], "No uncaught UI exceptions under load");
    fs.mkdirSync(".local", { recursive: true });
    fs.writeFileSync(
      ".local/sprint1-ui-under-load.json",
      JSON.stringify({ results, errors }, null, 2),
    );
    console.log(JSON.stringify({ passed: true, contexts: 4, checks: results }, null, 2));
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
    await browser.close();
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
