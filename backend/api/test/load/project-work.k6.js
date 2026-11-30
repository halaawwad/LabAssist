import http from "k6/http";
import { check, sleep } from "k6";

const base = __ENV.API_URL;
if (
  !/^http:\/\/(127\.0\.0\.1|localhost):\d+\/v1$/.test(base || "") ||
  __ENV.DISPOSABLE_TEST !== "yes"
)
  throw Error("Explicit local disposable API required");
const fixture = JSON.parse(open(__ENV.SPRINT2_USERS_FILE));
const purchasedOn = __ENV.PURCHASE_DATE;
if (!/^\d{4}-\d{2}-\d{2}$/.test(purchasedOn || "")) throw Error("Explicit PURCHASE_DATE required");
const mode = __ENV.LOAD_PROFILE || "concurrent";
if (!["concurrent", "sustained", "soak", "stress"].includes(mode))
  throw Error("Unknown bounded profile");
export const options = {
  scenarios: {
    workspace:
      mode === "stress"
        ? {
            executor: "ramping-vus",
            startVUs: 0,
            stages: [
              { duration: "10s", target: 37 },
              { duration: "15s", target: 37 },
              { duration: "10s", target: 74 },
              { duration: "15s", target: 74 },
              { duration: "10s", target: 111 },
              { duration: "15s", target: 111 },
              { duration: "10s", target: 0 },
            ],
            gracefulRampDown: "15s",
            gracefulStop: "20s",
          }
        : mode === "concurrent"
          ? { executor: "per-vu-iterations", vus: 37, iterations: 1, maxDuration: "2m" }
          : {
              executor: "constant-vus",
              vus: 37,
              duration: mode === "soak" ? "5m" : "45s",
              gracefulStop: "20s",
            },
  },
  thresholds: {
    checks: ["rate==1"],
    http_req_failed: ["rate==0"],
    http_req_duration: ["p(95)<2000"],
  },
};
function request(method, path, token, body, expected = 200) {
  const r = http.request(method, base + path, body === undefined ? null : JSON.stringify(body), {
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    tags: { name: method + " " + path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ":id") },
    responseCallback: http.expectedStatuses(expected),
  });
  check(r, { ["status " + expected]: (r) => r.status === expected });
  if (r.status !== expected) throw Error(path + " returned " + r.status);
  return r;
}
export function setup() {
  const users = Object.values(fixture.users).map((u) => ({
    ...u,
    token: request(
      "POST",
      "/auth/login",
      null,
      { role: u.role, identifier: u.identifier, password: u.password },
      201,
    ).json("accessToken"),
  }));
  const head = users.find((u) => u.role === "DEPARTMENT_HEAD"),
    students = users.filter((u) => u.role === "STUDENT"),
    sup = users.filter((u) => u.role === "SUPERVISOR");
  const existing = request("GET", "/department/project-groups", head.token).json("groups");
  for (let i = 0; i < 15; i++) {
    let group = existing.find((g) => g.projectNumber === "LOAD-" + i);
    if (!group)
      group = request(
        "POST",
        "/department/project-groups",
        head.token,
        {
          title: "Load project " + i,
          projectNumber: "LOAD-" + i,
          termId: fixture.termId,
          studentIds: [students[i * 2].id, students[i * 2 + 1].id],
          supervisorIds: [sup[i % 5].id],
          confirmedTransfer: false,
        },
        201,
      ).json();
    const id = group.id;
    students[i * 2].projectId = id;
    students[i * 2 + 1].projectId = id;
    sup[i % 5].projectId = id;
    const finance = request("GET", "/projects/" + id + "/finance", students[i * 2].token).json();
    if (!finance.budget)
      request("PUT", "/projects/" + id + "/budget", students[i * 2].token, {
        amount: "10000",
        currency: "ILS",
        expectedRevision: null,
      });
  }
  return { users, run: String(Date.now()).slice(-8) };
}
export default function (data) {
  const users = data.users;
  const u = users[(__VU - 1) % users.length];
  if (u.role === "STUDENT") {
    const p = "/projects/" + u.projectId;
    const workspace = request("GET", p, u.token).json();
    check(workspace, { "project identity preserved": (w) => w.id === u.projectId });
    const task = request(
      "POST",
      p + "/tasks",
      u.token,
      {
        title: "Load task " + __VU + "-" + __ITER,
        description: "Isolated workload",
        assignedTo: u.id,
        dueOn: null,
      },
      201,
    ).json();
    request("PATCH", p + "/tasks/" + task.id, u.token, {
      expectedRevision: task.revision,
      status: "DONE",
      needsHelp: false,
    });
    const key =
      "00000000-0000-4000-8000-" +
      (data.run + __VU.toString(16).padStart(2, "0") + __ITER.toString(16).padStart(2, "0"));
    const expense = {
      requestKey: key,
      purchasedOn,
      sellerName: "Isolated load test",
      lines: [{ label: "Resistor", quantity: 1, unitPrice: "2.00" }],
    };
    const saved = request("POST", p + "/expenses", u.token, expense, 201).json();
    const retry = request("POST", p + "/expenses", u.token, expense, 201).json();
    check(retry, { "retry does not duplicate expense": (v) => v.id === saved.id });
    const finance = request("GET", p + "/finance", u.token).json();
    check(finance, {
      "budget arithmetic consistent": (f) =>
        Math.round(Number(f.budget.spent) * 100) + Math.round(Number(f.budget.remaining) * 100) ===
        1000000,
    });
  } else if (u.role === "SUPERVISOR") {
    const groups = request("GET", "/projects/supervised", u.token).json();
    check(groups, { "supervisor has three groups": (g) => g.length === 3 });
    request("GET", "/projects/" + u.projectId + "/finance", u.token, undefined, 403);
  } else if (u.role === "DEPARTMENT_HEAD") {
    check(request("GET", "/department/project-groups", u.token).json("groups"), {
      "head sees fifteen groups": (g) => g.length === 15,
    });
  } else {
    request("GET", "/projects/mine", u.token, undefined, 403);
  }
  if (mode !== "concurrent") sleep(10);
}
