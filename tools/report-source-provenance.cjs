// Advisory-only release check; report bytes, editor content and submissions must stay unchanged.
const fs = require("node:fs"),
  crypto = require("node:crypto");
const api = process.env.REVIEW_API_URL || "http://127.0.0.1:3100/v1";
if (
  api !== "http://127.0.0.1:3100/v1" ||
  !process.env.REVIEW_EMAIL ||
  !process.env.REVIEW_PASSWORD ||
  !process.env.EXPECTED_PROJECT_NAME
)
  throw Error("Explicit local project credentials required");
(async () => {
  const login = await fetch(api + "/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      role: "STUDENT",
      identifier: process.env.REVIEW_EMAIL,
      password: process.env.REVIEW_PASSWORD,
    }),
  });
  const auth = await login.json();
  if (!auth.accessToken) throw Error("Login failed");
  const call = async (path, method = "GET") => {
    const r = await fetch(api + path, {
      method,
      headers: { authorization: "Bearer " + auth.accessToken, "content-type": "application/json" },
      ...(method === "POST" ? { body: "{}" } : {}),
    });
    const v = await r.json();
    if (!r.ok) throw Error(path + " " + r.status + " " + (v.message || ""));
    return v;
  };
  const project = await call("/projects/mine");
  if (project.name !== process.env.EXPECTED_PROJECT_NAME) throw Error("Unexpected project");
  const base = "/projects/" + project.id;
  const before = await call(base + "/report-workspaces/FINAL"),
    source = await call(base + "/report-sources/FINAL");
  const hash = crypto
    .createHash("sha256")
    .update(Buffer.from(source.base64, "base64"))
    .digest("hex");
  if (hash !== source.sha256) throw Error("Original hash mismatch");
  const review = await call(
    base + "/report-sources/review",
    process.env.RUN_ADVISORY_REVIEW === "yes" ? "POST" : "GET",
  );
  const result = review.result;
  if (
    review.status !== "SUCCEEDED" ||
    result?.reviewSchema !== 2 ||
    result?.sourceSha256 !== hash ||
    !result.advisory
  )
    throw Error("Review does not identify the unchanged original with schema 2");
  if (result.findings.length !== 17 || result.reviewedCharacters > result.sourceCharacters)
    throw Error("Invalid advisory scope");
  for (const f of result.findings) {
    if (["present", "partial"].includes(f.status) && (!f.evidence?.trim() || !f.pages?.length))
      throw Error("Positive finding lacks cited source evidence");
    if (f.pages?.some((n) => n < 1 || n > source.pages)) throw Error("Citation outside source");
  }
  const after = await call(base + "/report-workspaces/FINAL"),
    sourceAfter = await call(base + "/report-sources/FINAL");
  if (JSON.stringify(before) !== JSON.stringify(after) || sourceAfter.sha256 !== hash)
    throw Error("Review changed the report workspace");
  console.log(
    JSON.stringify({
      project: project.name,
      status: review.status,
      schema: result.reviewSchema,
      findings: result.findings.length,
      withPages: result.findings.filter((f) => f.pages?.length).length,
      sourceHashMatches: true,
      documentUnchanged: true,
      advisoryOnly: true,
    }),
  );
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
