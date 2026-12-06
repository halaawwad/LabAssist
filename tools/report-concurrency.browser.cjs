// Uses the API integration fixture on port 3193. Never point this test at operational data.
const fs = require("fs"),
  { chromium } = require("../node_modules/playwright");
(async () => {
  if (
    process.env.DISPOSABLE_TEST !== "yes" ||
    !process.env.TEST_DATABASE_URL?.includes("_test") ||
    !process.env.REPORT_TEST_PASSWORD
  )
    throw Error("Dedicated test database and explicit fixture credentials required");
  const base = "http://127.0.0.1:3193/v1";
  const login = async (role, identifier) => {
    const r = await fetch(base + "/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ role, identifier, password: process.env.REPORT_TEST_PASSWORD }),
    });
    if (r.status !== 201) throw Error("Test login " + r.status);
    return r.json();
  };
  const noor = await login("STUDENT", "s20265001@stu.najah.edu"),
    hala = await login("STUDENT", "s20265002@stu.najah.edu"),
    sup = await login("SUPERVISOR", "3020");
  const call = async (token, path, method = "GET", body) => {
    const r = await fetch(base + path, {
      method,
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!r.ok) throw Error(path + " " + r.status);
    return r.json();
  };
  const project = await call(noor.accessToken, "/projects/mine");
  if (project.name !== "Weekly project") throw Error("Dedicated Weekly project fixture required");
  const path = "/projects/" + project.id + "/report-workspaces/FINAL";
  const w = await call(sup.accessToken, path + "/window");
  await call(sup.accessToken, path + "/window", "PUT", {
    expectedRevision: w.revision,
    isOpen: true,
  });
  const doc = await call(noor.accessToken, path);
  await call(noor.accessToken, path, "PUT", {
    expectedRevision: doc.revision ?? -1,
    content: {
      meta: {
        title: "Shared concurrency baseline",
        department: "Computer Engineering",
        specialization: "Computer Engineering",
        supervisor: "Test supervisor",
        students: [
          { name: "Noor test", number: "20265001" },
          { name: "Hala test", number: "20265002" },
        ],
        date: "2026-12-06",
      },
      sections: [
        {
          id: "introduction",
          title: "Introduction",
          blocks: [{ id: "intro-text", kind: "paragraph", text: "Shared initial introduction" }],
        },
        {
          id: "results",
          title: "Results and Analysis",
          blocks: [{ id: "results-text", kind: "paragraph", text: "Shared initial results" }],
        },
      ],
    },
  });
  const browser = await chromium.launch({
    executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
    headless: true,
  });
  try {
    const make = async (token, mobile) => {
      const context = await browser.newContext({
        viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 1100 },
      });
      await context.addInitScript(
        ({ token, mobile }) => {
          if (window === top && !sessionStorage.getItem("concurrency-test-initialized")) {
            sessionStorage.setItem(
              mobile ? "labassist.refresh.v1" : "labassist.web.refresh.v1",
              token,
            );
            sessionStorage.setItem("concurrency-test-initialized", "yes");
          }
        },
        { token, mobile },
      );
      await context.route("**/v1/**", async (r) => {
        const url = new URL(r.request().url());
        if (url.port !== "3100") throw Error("Unexpected API destination");
        const response = await r.fetch({
          url: base + url.pathname.replace(/^\/v1/, "") + url.search,
        });
        await r.fulfill({ response });
      });
      const page = await context.newPage();
      return page;
    };
    const a = await make(noor.refreshToken, false),
      b = await make(hala.refreshToken, true);
    const errors = [];
    a.on("pageerror", (e) => errors.push(e.message));
    b.on("pageerror", (e) => errors.push(e.message));
    await a.goto("http://127.0.0.1:8080/reports?type=final");
    await b.goto("http://127.0.0.1:8140/native/student/reports");
    await b.getByRole("button", { name: "Final report", exact: true }).click();
    await a.locator("#final-project-title").waitFor({ timeout: 60000 });
    await b
      .getByRole("textbox", { name: "Project title", exact: true })
      .waitFor({ timeout: 60000 });
    await a.locator("#final-project-title").fill("Noor title retained");
    await b
      .getByRole("textbox", { name: "Engineering department", exact: true })
      .fill("Hala department retained");
    await a.getByRole("button", { name: "Save Draft", exact: true }).first().click();
    await a.getByText("Final report draft saved to the project.", { exact: true }).waitFor();
    await b.getByRole("button", { name: "Save Draft", exact: true }).first().click();
    await b.getByText(/saved/i).first().waitFor();
    await b.waitForTimeout(500);
    let merged = await call((await login("STUDENT", "s20265001@stu.najah.edu")).accessToken, path);
    if (
      merged.content.meta.title !== "Noor title retained" ||
      merged.content.meta.department !== "Hala department retained"
    )
      throw Error("Disjoint edits lost");
    console.log("PASS real web/mobile disjoint saves preserve both authors");
    await a.reload();
    await b.reload();
    await b.getByRole("button", { name: "Final report", exact: true }).click();
    await a.locator("#final-project-title").waitFor({ timeout: 30000 });
    await b
      .getByRole("textbox", { name: "Project title", exact: true })
      .waitFor({ timeout: 30000 });
    await a.locator("#final-project-title").fill("Noor competing title");
    await b
      .getByRole("textbox", { name: "Project title", exact: true })
      .fill("Hala competing title");
    await a.getByRole("button", { name: "Save Draft", exact: true }).first().click();
    await a.getByText("Final report draft saved to the project.", { exact: true }).waitFor();
    await b.getByRole("button", { name: "Save Draft", exact: true }).first().click();
    await b
      .getByText("Review teammate changes · مراجعة تعديل زميلتك", { exact: true })
      .waitFor({ timeout: 30000 });
    if (
      (await b.getByRole("textbox", { name: "Project title", exact: true }).inputValue()) !==
      "Hala competing title"
    )
      throw Error("Local edit lost on conflict");
    await b.screenshot({ path: ".local/concurrent-mobile-review.png", fullPage: false });
    await b
      .getByRole("button", { name: "Keep teammate version · احتفظي بتعديل زميلتي", exact: true })
      .click();
    await b
      .getByRole("button", { name: "Save reviewed draft · حفظ النسخة المراجعة", exact: true })
      .click();
    await b.waitForTimeout(500);
    merged = await call((await login("STUDENT", "s20265001@stu.najah.edu")).accessToken, path);
    if (merged.content.meta.title !== "Noor competing title")
      throw Error("Explicit resolution not persisted");
    await a.reload();
    await b.reload();
    await b.getByRole("button", { name: "Final report", exact: true }).click();
    await a.locator("#final-project-title").waitFor();
    await b.getByRole("textbox", { name: "Project title", exact: true }).waitFor();
    await a.locator("#final-project-title").fill("Noor web explicit resolution");
    await b.getByRole("textbox", { name: "Project title", exact: true }).fill("Hala saved first");
    await b.getByRole("button", { name: "Save Draft", exact: true }).first().click();
    await b.waitForTimeout(500);
    await a.getByRole("button", { name: "Save Draft", exact: true }).first().click();
    await a
      .getByRole("heading", { name: "Review teammate changes · مراجعة تعديل زميلتك", exact: true })
      .waitFor({ timeout: 30000 });
    if ((await a.locator("#final-project-title").inputValue()) !== "Noor web explicit resolution")
      throw Error("Web local edit lost");
    await a.getByRole("radio", { name: /Keep my version/ }).click();
    await a
      .getByRole("button", { name: "Save reviewed draft · حفظ النسخة المراجعة", exact: true })
      .click();
    await a.waitForTimeout(500);
    merged = await call((await login("STUDENT", "s20265001@stu.najah.edu")).accessToken, path);
    if (merged.content.meta.title !== "Noor web explicit resolution")
      throw Error("Web explicit resolution failed");
    console.log("PASS reverse race shows web conflict review and saves explicit selection");
    if (errors.length) throw Error(errors.join(";"));
    console.log(
      "PASS same-field conflict preserves Hala text, shows both copies and persists explicit choice; no operational writes",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
