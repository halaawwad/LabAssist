import http from "k6/http";
import { check, sleep } from "k6";
import { SharedArray } from "k6/data";
import { Trend } from "k6/metrics";
const base = __ENV.API_URL;
if (!base || !/^http:\/\/(127\.0\.0\.1|localhost):\d+\/v1$/.test(base))
  throw Error("Explicit local disposable API_URL required");
const users = new SharedArray("disposable auth users", () =>
  JSON.parse(open(__ENV.AUTH_USERS_FILE)),
);
const mode = __ENV.LOAD_PROFILE || "concurrent";
if (!["concurrent", "sustained", "spike", "stress", "soak"].includes(mode))
  throw Error("Unknown LOAD_PROFILE");
const burst = Number(__ENV.BURST_USERS || 74);
if (![74, 111, 148, 222].includes(burst)) throw Error("Unsupported bounded BURST_USERS");
const count = mode === "stress" ? 111 : mode === "spike" ? burst : 37;
if (users.length < count) throw Error("Insufficient isolated accounts");
const loginTime = new Trend("login_duration", true);
const scenario =
  mode === "stress"
    ? {
        executor: "ramping-vus",
        startVUs: 0,
        stages: [
          { duration: "15s", target: 18 },
          { duration: "20s", target: 37 },
          { duration: "20s", target: 74 },
          { duration: "20s", target: 111 },
          { duration: "15s", target: 0 },
        ],
        gracefulRampDown: "20s",
        gracefulStop: "25s",
      }
    : mode === "sustained" || mode === "soak"
      ? {
          executor: "constant-vus",
          vus: count,
          duration: mode === "soak" ? "5m" : "45s",
          gracefulStop: "25s",
        }
      : { executor: "per-vu-iterations", vus: count, iterations: 1, maxDuration: "2m" };
export const options = {
  scenarios: { auth: scenario },
  thresholds: { http_req_failed: ["rate==0"], checks: ["rate==1"], login_duration: ["p(95)<2000"] },
};
export default function () {
  const user = users[__VU - 1],
    headers = { "Content-Type": "application/json" };
  const login = http.post(base + "/auth/login", JSON.stringify(user), {
    headers,
    tags: { name: "login" },
  });
  loginTime.add(login.timings.duration);
  if (!check(login, { "login accepted": (r) => r.status === 201 })) return;
  const session = login.json();
  const me = http.get(base + "/auth/me", {
    headers: { Authorization: "Bearer " + session.accessToken },
    tags: { name: "me" },
  });
  check(me, {
    "own identity and role": (r) =>
      r.status === 200 && r.json("id") === session.account.id && r.json("role") === user.role,
  });
  const refreshed = http.post(
    base + "/auth/refresh",
    JSON.stringify({ refreshToken: session.refreshToken }),
    { headers, tags: { name: "refresh" } },
  );
  if (
    !check(refreshed, {
      "fresh tokens": (r) =>
        r.status === 201 &&
        r.json("refreshToken") !== session.refreshToken &&
        r.json("accessToken") !== session.accessToken,
    })
  )
    return;
  const logout = http.post(base + "/auth/logout", "{}", {
    headers: { ...headers, Authorization: "Bearer " + refreshed.json("accessToken") },
    tags: { name: "logout" },
  });
  check(logout, { "logout accepted": (r) => r.status === 201 && r.json("ok") === true });
  if (["sustained", "stress", "soak"].includes(mode)) sleep(10);
}
