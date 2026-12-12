import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiError, LEARNING_AI_TIMEOUT_MS, SessionClient, learningAiRoute } from "../../../shared/auth/session-client";

/** Sprint 8: long AI generation routes get 120 s, other routes keep their timeouts, duplicates never start a second call. */
const account = { id: "a", status: "ACTIVE", role: "STUDENT", fullName: "Test", email: "test@example.test" };
const ws = "/learning-hub/workspaces/w1";
let pending: { url: string; method: string; body?: string; resolve: (v: unknown) => void; signal: AbortSignal }[];
const ok = (value: unknown) => ({ ok: true, status: 200, json: async () => value });

async function client() {
  pending = [];
  const transport = vi.fn((url: string, options: any) => {
    if (url.endsWith("/auth/login")) return Promise.resolve(ok({ account, accessToken: "access", refreshToken: "refresh" }));
    return new Promise((resolve, reject) => {
      pending.push({ url, method: options.method, body: options.body, resolve, signal: options.signal });
      options.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
    });
  });
  const c = new SessionClient("http://api.test", { read: async () => null, write: async () => {}, clear: async () => {} }, transport as any);
  await c.login("STUDENT", "student", "test");
  return { c, transport };
}
const abortedAfter = async (promise: Promise<unknown>, ms: number) => {
  const outcome = promise.then(() => "resolved", (e) => e);
  await vi.advanceTimersByTimeAsync(ms - 1);
  expect(pending.at(-1)!.signal.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(pending.at(-1)!.signal.aborted).toBe(true);
  const error = await outcome;
  expect(error).toBeInstanceOf(ApiError);
  expect((error as ApiError).status).toBe(0);
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("classifies only Sprint 8 AI generation POSTs as long-running", () => {
  for (const path of [
    `${ws}/plan/draft/generate`,
    `${ws}/plan/draft/messages`,
    `${ws}/plan/reschedule`,
    `${ws}/plan/tasks/t1/topics/relay-basics/lesson`,
    `${ws}/mentor/conversations/c1/messages`,
    `${ws}/mentor/conversations/c1/messages/m1/answer`,
    "/projects/p1/report-workspaces/FINAL/ai-review",
    "/projects/p1/report-workspaces/PRESENTATION/ai-review",
  ])
    expect(learningAiRoute(path, "POST")).toBe(true);
  for (const [path, method] of [
    [`${ws}/plan`, "GET"],
    [`${ws}/plan/reschedule/apply`, "POST"],
    [`${ws}/plan/draft/approve`, "POST"],
    ["/projects/p1/report-workspaces/FINAL/ai-review", "GET"],
    ["/projects/p1/report-sources/review", "POST"],
    ["/projects/p1/purchase-assistant/preview", "POST"],
    [`${ws}/mentor/conversations`, "POST"],
  ] as const)
    expect(learningAiRoute(path, method)).toBe(false);
});

it("gives plan generation 120 s and keeps other timeouts unchanged", async () => {
  const { c } = await client();
  await abortedAfter(c.authorizedRequest(`${ws}/plan/draft/generate`, "POST", { expectedRevision: 0 }), LEARNING_AI_TIMEOUT_MS);
  await abortedAfter(c.authorizedRequest("/projects/p1/report-workspaces/FINAL/ai-review", "POST", { expectedRevision: 1 }), 120000);
  await abortedAfter(c.authorizedRequest(`${ws}/plan`), 15000);
  await abortedAfter(c.authorizedRequest("/projects/p1/report-sources/review", "POST"), 60000);
  await abortedAfter(c.authorizedRequest("/projects/p1/purchase-assistant/preview", "POST", {}), 45000);
});

it("never sends a duplicate AI request while one is pending and never replays after a timeout", async () => {
  const { c, transport } = await client();
  const calls = () => transport.mock.calls.length - 1;
  const first = c.authorizedRequest(`${ws}/plan/draft/generate`, "POST", { expectedRevision: 0 });
  const again = c.authorizedRequest(`${ws}/plan/draft/generate`, "POST", { expectedRevision: 0 });
  await expect(c.authorizedRequest(`${ws}/plan/draft/generate`, "POST", { expectedRevision: 3 })).rejects.toMatchObject({ status: 409 });
  expect(calls()).toBe(1);
  pending[0]!.resolve(ok({ draft: true }));
  await expect(first).resolves.toEqual({ draft: true });
  await expect(again).resolves.toEqual({ draft: true });
  // Once settled, a new request is allowed; a timed-out one is not replayed.
  const later = c.authorizedRequest(`${ws}/plan/draft/generate`, "POST", { expectedRevision: 1 }).catch((e) => e);
  expect(calls()).toBe(2);
  await vi.advanceTimersByTimeAsync(LEARNING_AI_TIMEOUT_MS);
  expect(await later).toMatchObject({ status: 0 });
  expect(calls()).toBe(2);
  // Unrelated requests are never deduplicated.
  void c.authorizedRequest(`${ws}/plan`).catch(() => {});
  void c.authorizedRequest(`${ws}/plan`).catch(() => {});
  expect(calls()).toBe(4);
});
