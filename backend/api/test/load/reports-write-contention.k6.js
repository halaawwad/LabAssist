import http from "k6/http";
import { check, sleep } from "k6";
import { Counter, Rate, Trend } from "k6/metrics";
const base = __ENV.API_URL;
if (
  base !== "http://127.0.0.1:3193/v1" ||
  __ENV.DISPOSABLE_TEST !== "yes" ||
  !__ENV.TEST_DATABASE_URL?.includes("_test") ||
  !__ENV.REPORT_TEST_PASSWORD
)
  throw Error("Explicit isolated report fixture required");
const saves = new Counter("report_successful_saves"),
  conflicts = new Counter("report_stale_conflicts"),
  correct = new Rate("report_write_correct"),
  duration = new Trend("report_write_duration", true);
export const options = {
  scenarios: {
    writers: { executor: "constant-vus", vus: 2, duration: "30s", gracefulStop: "10s" },
  },
  thresholds: {
    checks: ["rate==1"],
    report_write_correct: ["rate==1"],
    report_successful_saves: ["count>0"],
    report_stale_conflicts: ["count>0"],
    report_write_duration: ["p(95)<1500"],
  },
};
export function setup() {
  const users = ["s20265001@stu.najah.edu", "s20265002@stu.najah.edu"].map((identifier) => {
    const r = http.post(
      base + "/auth/login",
      JSON.stringify({ role: "STUDENT", identifier, password: __ENV.REPORT_TEST_PASSWORD }),
      { headers: { "Content-Type": "application/json" } },
    );
    if (r.status !== 201) throw Error("Fixture login failed");
    return r.json("accessToken");
  });
  const h = { headers: { Authorization: "Bearer " + users[0] } };
  const p = http.get(base + "/projects/mine", h).json();
  if (p.name !== "Weekly project") throw Error("Wrong fixture");
  return { users, project: p.id };
}
export default function (data) {
  const path =
      base +
      "/projects/" +
      data.project +
      "/report-workspaces/" +
      (__ITER % 2 ? "PRESENTATION" : "FINAL"),
    params = {
      headers: {
        Authorization: "Bearer " + data.users[__VU - 1],
        "Content-Type": "application/json",
      },
      responseCallback: http.expectedStatuses(200, 409),
    };
  const current = http.get(path, params);
  if (!check(current, { "draft read succeeds": (r) => r.status === 200 })) {
    correct.add(false);
    return;
  }
  const doc = current.json(),
    marker = String(__VU) + "-" + String(__ITER);
  const assetIds = (value) => {
    const ids = new Set();
    const visit = (v) => {
      if (typeof v === "string" && v.startsWith("labassist-report-asset:v1:"))
        JSON.parse(v.slice("labassist-report-asset:v1:".length)).forEach((id) => ids.add(id));
      else if (Array.isArray(v)) v.forEach(visit);
      else if (v && typeof v === "object") Object.values(v).forEach(visit);
    };
    visit(value);
    return Array.from(ids);
  };
  const body = JSON.stringify({
    expectedRevision: doc.revision ?? -1,
    content: { ...doc.content, loadMarker: marker },
    assetIds: assetIds(doc.content),
  });
  const responses = http.batch([
    { method: "PUT", url: path, body, params },
    { method: "PUT", url: path, body, params },
  ]);
  let won = 0;
  for (const r of responses) {
    duration.add(r.timings.duration);
    if (r.status === 200) {
      saves.add(1);
      won++;
    } else if (r.status === 409) conflicts.add(1);
    correct.add(
      check(r, {
        "CAS accepts or rejects stale revision": (r) => r.status === 200 || r.status === 409,
      }),
    );
  }
  correct.add(check(won, { "at most one captured-revision writer wins": (n) => n <= 1 }));
  if (responses.some((r) => r.status === 409)) {
    const latest = http.get(path, params);
    const d = latest.json();
    const retry = http.put(
      path,
      JSON.stringify({
        expectedRevision: d.revision,
        content: { ...d.content, loadRetry: marker },
        assetIds: assetIds(d.content),
      }),
      params,
    );
    correct.add(
      check(retry, {
        "retry rechecks latest revision": (r) => r.status === 200 || r.status === 409,
      }),
    );
    if (retry.status === 200) saves.add(1);
    else if (retry.status === 409) conflicts.add(1);
  }
  sleep(2);
}
