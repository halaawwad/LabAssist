// Final import acceptance against an explicitly isolated fixture API; no operational writes.
const fs = require("node:fs"),
  crypto = require("node:crypto");
const api = process.env.API_URL,
  db = new URL(process.env.TEST_DATABASE_URL || "http://invalid");
if (
  process.env.DISPOSABLE_TEST !== "yes" ||
  api !== "http://127.0.0.1:3193/v1" ||
  !["localhost", "127.0.0.1"].includes(db.hostname) ||
  !db.pathname.endsWith("_test")
)
  throw Error("Isolated API3193 and explicit _test database required");
for (const key of ["REPORT_TEST_PASSWORD", "REPORT_PDF_PATH", "REPORT_PPTX_PATH"])
  if (!process.env[key]) throw Error("Missing " + key);
const assert = (ok, message) => {
  if (!ok) throw Error(message);
};
async function call(token, path, method = "GET", body) {
  const response = await fetch(api + path, {
    method,
    headers: {
      authorization: "Bearer " + token,
      ...(body instanceof FormData ? {} : { "content-type": "application/json" }),
    },
    ...(body ? { body: body instanceof FormData ? body : JSON.stringify(body) } : {}),
  });
  const value = await response.json();
  return { status: response.status, value };
}
async function login(role, identifier) {
  const r = await call("", "/auth/login", "POST", {
    role,
    identifier,
    password: process.env.REPORT_TEST_PASSWORD,
  });
  assert(r.status === 201, "Fixture login failed");
  return r.value.accessToken;
}
function upload(token, path, kind, bytes, name, revision) {
  const form = new FormData();
  form.append("file", new Blob([bytes]), name);
  form.append("expectedRevision", String(revision));
  return call(token, path + "/report-imports/" + kind, "POST", form);
}
(async () => {
  const student = await login("STUDENT", "s20265001@stu.najah.edu"),
    supervisor = await login("SUPERVISOR", "3020");
  const project = (await call(student, "/projects/mine")).value;
  assert(project.name === "Weekly project", "Unexpected test project");
  const path = "/projects/" + project.id;
  for (const [kind, file] of [
    ["FINAL", process.env.REPORT_PDF_PATH],
    ["PRESENTATION", process.env.REPORT_PPTX_PATH],
  ]) {
    const priorStaffSource = await call(supervisor, path + "/report-sources/" + kind);
    const bytes = fs.readFileSync(file),
      hash = crypto.createHash("sha256").update(bytes).digest("hex");
    let doc = (await call(student, path + "/report-workspaces/" + kind)).value;
    if (doc.state === "SUBMITTED") {
      const r = await call(supervisor, path + "/report-workspaces/" + kind + "/reopen", "POST", {
        expectedRevision: doc.revision,
      });
      assert(r.status < 300, "Could not reopen test draft");
    }
    let window = (await call(student, path + "/report-workspaces/" + kind + "/window")).value;
    if (!window.isOpen) {
      const r = await call(supervisor, path + "/report-workspaces/" + kind + "/window", "PUT", {
        expectedRevision: window.revision,
        isOpen: true,
      });
      assert(r.status < 300, "Could not open test window");
    }
    doc = (await call(student, path + "/report-workspaces/" + kind)).value;
    const oldRevision = doc.revision ?? -1;
    const uploaded = await upload(
      student,
      path,
      kind,
      bytes,
      kind === "FINAL" ? "Release.pdf" : "Release.pptx",
      oldRevision,
    );
    assert(
      uploaded.status === 201,
      "Upload " + kind + " failed " + uploaded.status + " " + JSON.stringify(uploaded.value),
    );
    const source = (await call(student, path + "/report-sources/" + kind)).value;
    assert(
      crypto.createHash("sha256").update(Buffer.from(source.base64, "base64")).digest("hex") ===
        hash,
      "Original bytes changed",
    );
    assert(source.sha256 === hash, "Stored source hash differs");
    const privateSource = await call(supervisor, path + "/report-sources/" + kind);
    assert(
      priorStaffSource.status === 404
        ? privateSource.status === 404
        : privateSource.status === priorStaffSource.status &&
            privateSource.value.sha256 === priorStaffSource.value.sha256 &&
            privateSource.value.name === priorStaffSource.value.name,
      "A private upload replaced the supervisor submitted source",
    );
    const stale = await upload(
      student,
      path,
      kind,
      bytes,
      "Stale." + (kind === "FINAL" ? "pdf" : "pptx"),
      oldRevision,
    );
    assert(stale.status === 409, "Stale upload was not rejected: " + stale.status);
    assert(
      (await call(student, path + "/report-sources/" + kind)).value.sha256 === hash,
      "Stale upload replaced the original",
    );
    doc = (await call(student, path + "/report-workspaces/" + kind)).value;
    const submitted = await call(
      student,
      path + "/report-workspaces/" + kind + "/submissions",
      "POST",
      {
        expectedRevision: doc.revision,
        requestKey: crypto.randomUUID(),
        note: "Isolated final release acceptance",
      },
    );
    assert(submitted.status < 300, "Imported submission failed " + submitted.status);
    const staffSource = await call(supervisor, path + "/report-sources/" + kind);
    assert(
      staffSource.status === 200 && staffSource.value.sha256 === hash,
      "Supervisor source differs from submitted original",
    );
    window = (await call(student, path + "/report-workspaces/" + kind + "/window")).value;
    const closed = await call(supervisor, path + "/report-workspaces/" + kind + "/window", "PUT", {
      expectedRevision: window.revision,
      isOpen: false,
    });
    assert(closed.status < 300, "Could not close test window");
    const denied = await upload(
      student,
      path,
      kind,
      bytes,
      "Closed." + (kind === "FINAL" ? "pdf" : "pptx"),
      doc.revision,
    );
    assert(denied.status === 409, "Closed submission window accepted upload");
    window = (await call(student, path + "/report-workspaces/" + kind + "/window")).value;
    await call(supervisor, path + "/report-workspaces/" + kind + "/window", "PUT", {
      expectedRevision: window.revision,
      isOpen: true,
    });
    console.log(
      "PASS " +
        kind +
        ": " +
        bytes.length +
        " bytes; " +
        source.pages +
        " pages/slides; immutable hash, private draft, stale rejection, submitted supervisor access, closed-window rejection",
    );
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
