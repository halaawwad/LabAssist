if (
  process.env.DISPOSABLE_TEST !== "yes" ||
  !process.env.TEST_DATABASE_URL ||
  !new URL(process.env.TEST_DATABASE_URL).pathname.endsWith("_test") ||
  !["127.0.0.1", "localhost"].includes(new URL(process.env.TEST_DATABASE_URL).hostname)
)
  throw Error("Explicit local disposable test database required");
const fs = require("fs"),
  path = require("path"),
  assert = require("assert/strict"),
  { chromium } = require(path.resolve("node_modules/playwright"));
const { Client } = require(path.resolve("backend/api/node_modules/pg"));
const api = "http://127.0.0.1:3198/v1",
  headWeb = "http://127.0.0.1:8111",
  web = "http://127.0.0.1:8110",
  mobile = "http://localhost:8112";
(async () => {
  const fixture = JSON.parse(fs.readFileSync(".local/sprint2-e2e-fixtures.json")),
    users = fixture.users,
    contexts = [],
    errors = [],
    steps = [];
  const login = async (key) => {
    const u = users[key],
      r = await fetch(api + "/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: u.role, identifier: u.identifier, password: u.password }),
      });
    assert.equal(r.status, 201);
    return r.json();
  };
  const token = (await login("head")).accessToken;
  const groups = async () =>
    (
      await (
        await fetch(api + "/department/project-groups", {
          headers: { Authorization: "Bearer " + token },
        })
      ).json()
    ).groups;
  const browser = await chromium.launch({
    executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
    headless: true,
  });
  async function pageFor(kind, key, url) {
    const session = await login(key),
      ctx = await browser.newContext({
        viewport: kind === "mobile" ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
      });
    contexts.push(ctx);
    await ctx.addInitScript(
      ({ token, key }) => {
        if (!sessionStorage.getItem(key)) sessionStorage.setItem(key, token);
      },
      {
        token: session.refreshToken,
        key: kind === "mobile" ? "labassist.refresh.v1" : "labassist.web.refresh.v1",
      },
    );
    const page = await ctx.newPage();
    page.setDefaultTimeout(60000);
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 180000 });
    return page;
  }
  let desktop, phone;
  try {
    desktop = await pageFor("web", "head", headWeb);
    await desktop.getByRole("button", { name: "Groups", exact: true }).click();
    let source = (await groups()).find((g) => g.projectNumber === "UI-SOURCE");
    if (!source) {
      await desktop.getByRole("button", { name: "Add group", exact: true }).click();
      const d = desktop.getByRole("dialog", { name: "Group details" });
      await d.getByLabel("Project number / code", { exact: true }).fill("UI-SOURCE");
      for (const key of ["student1", "student2", "student3", "supervisor1", "supervisor2"])
        await d.getByRole("checkbox", { name: new RegExp("Sprint2 " + key + "\\b") }).check();
      const response = desktop.waitForResponse(
        (r) => r.url() === api + "/department/project-groups" && r.request().method() === "POST",
      );
      await d.getByRole("button", { name: "Save group", exact: true }).click();
      assert.equal((await response).status(), 201);
      await d.waitFor({ state: "hidden" });
      source = (await groups()).find((g) => g.projectNumber === "UI-SOURCE");
    }
    assert.equal(source.supervisorIds.length, 2);
    steps.push("web head creates three-student/two-supervisor group");
    phone = await pageFor("mobile", "head", mobile + "/native/department");
    await phone.getByRole("tab", { name: "Groups", exact: true }).click();
    await phone.getByRole("button", { name: "Refresh groups", exact: true }).click();
    if (!(await groups()).some((g) => g.projectNumber === "UI-TARGET")) {
      await phone.getByRole("button", { name: "Add group", exact: true }).click();
      await phone.getByLabel("Project number", { exact: true }).fill("UI-TARGET");
      await phone.getByLabel("Project name (optional)", { exact: true }).fill("Target UI");
      for (const key of ["student4", "student5", "supervisor3"])
        await phone.getByRole("button", { name: new RegExp("^Sprint2 " + key + " ·") }).click();
      const response = phone.waitForResponse(
        (r) => r.url() === api + "/department/project-groups" && r.request().method() === "POST",
      );
      await phone.getByRole("button", { name: "Save group", exact: true }).click();
      assert.equal((await response).status(), 201);
      await phone.getByText("Group saved.", { exact: true }).waitFor();
    }
    steps.push("mobile head creates the second group");
    await desktop.getByRole("button", { name: "Refresh groups", exact: true }).click();
    const card = desktop.locator("article").filter({ hasText: "UI-TARGET" });
    await card.getByRole("button", { name: /Edit group:/ }).click();
    const d = desktop.getByRole("dialog", { name: "Group details" });
    await d.getByRole("checkbox", { name: /Sprint2 student3\b/ }).check();
    const declined = desktop.waitForResponse(
      (r) => r.url().includes("/department/project-groups/") && r.request().method() === "PATCH",
    );
    await d.getByRole("button", { name: "Save group", exact: true }).click();
    assert.equal((await declined).status(), 409);
    await d.getByRole("alert").waitFor();
    assert.ok(
      (await groups())
        .find((g) => g.projectNumber === "UI-SOURCE")
        .studentIds.includes(users.student3.id),
    );
    await d.getByRole("checkbox", { name: "I confirm these transfers.", exact: true }).check();
    const moved = desktop.waitForResponse(
      (r) => r.url().includes("/department/project-groups/") && r.request().method() === "PATCH",
    );
    await d.getByRole("button", { name: "Save group", exact: true }).click();
    assert.equal((await moved).status(), 200);
    await d.waitFor({ state: "hidden" });
    let state = await groups();
    assert.equal(state.find((g) => g.projectNumber === "UI-SOURCE").studentIds.length, 2);
    assert.equal(state.find((g) => g.projectNumber === "UI-TARGET").studentIds.length, 3);
    steps.push("web transfer denied without confirmation and accepted with it");
    await phone.getByRole("button", { name: "Refresh groups", exact: true }).click();
    await phone.getByRole("button", { name: "Actions for UI-SOURCE", exact: true }).click();
    await phone.getByRole("button", { name: "Edit", exact: true }).click();
    await phone.getByRole("button", { name: new RegExp("^Sprint2 student3 ·") }).click();
    const noConsent = phone.waitForResponse(
      (r) => r.url().includes("/department/project-groups/") && r.request().method() === "PATCH",
    );
    await phone.getByRole("button", { name: "Save group", exact: true }).click();
    assert.equal((await noConsent).status(), 409);
    await phone.getByRole("button", { name: "Confirm transfers", exact: true }).click();
    const back = phone.waitForResponse(
      (r) => r.url().includes("/department/project-groups/") && r.request().method() === "PATCH",
    );
    await phone.getByRole("button", { name: "Save group", exact: true }).click();
    assert.equal((await back).status(), 200);
    steps.push("mobile transfer back requires explicit confirmation");
    const db = new Client({ connectionString: process.env.TEST_DATABASE_URL });
    await db.connect();
    try {
      const history = (
        await db.query(
          "SELECT project_id,left_at FROM labassist_student.project_students WHERE student_id=$1 ORDER BY joined_at",
          [users.student3.id],
        )
      ).rows;
      assert.ok(history.length >= 3);
      assert.equal(history.filter((r) => r.left_at === null).length, 1);
      assert.equal(history.find((r) => r.left_at === null).project_id, source.id);
    } finally {
      await db.end();
    }
    steps.push("database preserves dated history and one active membership");
    const student = await pageFor("web", "student3", web + "/project");
    await student.getByRole("button", { name: "Edit Abstract", exact: true }).click();
    await student.getByLabel("Project title", { exact: true }).fill("UI verified project");
    await student
      .getByLabel("Project abstract", { exact: true })
      .fill("A real browser update shared across both clients.");
    const saved = student.waitForResponse(
      (r) => r.url() === api + "/projects/" + source.id && r.request().method() === "PATCH",
    );
    await student.getByRole("button", { name: "Save Changes", exact: true }).click();
    assert.equal((await saved).status(), 200);
    steps.push("student web saves project details");
    const teammate = await pageFor("mobile", "student2", mobile + "/native/student/project");
    await teammate.getByText("UI verified project", { exact: true }).first().waitFor();
    await teammate
      .getByText("A real browser update shared across both clients.", { exact: true })
      .waitFor();
    steps.push("teammate mobile reads the same persisted project details");
    assert.deepEqual(errors, []);
    fs.writeFileSync(
      ".local/sprint2-group-browser.json",
      JSON.stringify({ passed: true, steps, errors }, null, 2),
    );
    console.log(JSON.stringify({ passed: true, steps }));
  } catch (error) {
    for (const [name, page] of [
      ["web", desktop],
      ["mobile", phone],
    ])
      if (page) {
        await page
          .screenshot({ path: ".local/sprint2-" + name + "-failure.png", fullPage: true })
          .catch(() => {});
        fs.writeFileSync(
          ".local/sprint2-" + name + "-failure.html",
          await page.content().catch(() => ""),
        );
      }
    throw error;
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
    await browser.close();
  }
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
