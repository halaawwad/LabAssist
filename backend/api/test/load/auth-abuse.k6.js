import http from "k6/http";
import { check, sleep } from "k6";
import { Counter } from "k6/metrics";
const base = __ENV.ABUSE_API_URL;
if (!base || !/^http:\/\/(127\.0\.0\.1|localhost):\d+\/v1$/.test(base))
  throw Error("Explicit isolated local ABUSE_API_URL required");
http.setResponseCallback(http.expectedStatuses(401, 429));
const blocked = new Counter("blocked_attempts");
export const options = {
  vus: 1,
  iterations: 1,
  thresholds: { checks: ["rate==1"], http_req_failed: ["rate==0"], blocked_attempts: ["count==5"] },
};
export default function () {
  const headers = { "Content-Type": "application/json" },
    body = JSON.stringify({
      role: "STUDENT",
      identifier: "s29870001@stu.najah.edu",
      password: "DeliberatelyWrongPassword!",
    });
  for (let i = 0; i < 65; i++) {
    const r = http.post(base + "/auth/login", body, { headers, tags: { name: "wrong-login" } });
    if (i < 60) check(r, { "wrong password rejected before rate limit": (x) => x.status === 401 });
    else {
      blocked.add(r.status === 429 ? 1 : 0);
      check(r, {
        "excess attempts limited safely": (x) =>
          x.status === 429 && Number(x.headers["Retry-After"]) > 0 && !!x.json("requestId"),
      });
    }
  }
  sleep(61);
  const retry = http.post(base + "/auth/login", body, {
    headers,
    tags: { name: "after-cooldown" },
  });
  check(retry, {
    "retry allowed after cooldown without accepting wrong password": (r) => r.status === 401,
  });
}
