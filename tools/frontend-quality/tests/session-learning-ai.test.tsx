import { expect, it, vi } from "vitest";
import { ApiError, SessionClient, learningAiRoute, LEARNING_AI_TIMEOUT_MS } from "../../../shared/auth/session-client";

const route = "/learning-hub/workspaces/w1/plan/draft/generate";
const ok = (value: unknown) => ({ ok: true, status: 200, json: async () => value });

it("recognizes AI POST routes, including queries, but not reads or unrelated writes", () => {
  expect(learningAiRoute(`${route}?lang=en`, "POST")).toBe(true);
  expect(learningAiRoute(route, "GET")).toBe(false);
  expect(learningAiRoute("/projects/p/report-workspaces/PRESENTATION/ai-review", "POST")).toBe(true);
  expect(learningAiRoute("/projects/p/report-workspaces/OTHER/ai-review", "POST")).toBe(false);
});

it("coalesces matching AI submissions, rejects conflicting bodies, and releases the route after settlement", async () => {
  let finish!: (value: ReturnType<typeof ok>) => void;
  const transport = vi.fn((url: string) => url.endsWith("/auth/login")
    ? Promise.resolve(ok({ accessToken: "access", refreshToken: "refresh", account: { id: "a", status: "ACTIVE" } }))
    : new Promise<ReturnType<typeof ok>>(resolve => { finish = resolve; }));
  const client = new SessionClient("http://example.test", { read: async () => null, write: async () => {}, clear: async () => {} }, transport);
  await client.login("STUDENT", "student", "password");
  const first = client.authorizedRequest(`${route}?first=1`, "POST", { revision: 1 });
  const duplicate = client.authorizedRequest(`${route}?second=2`, "POST", { revision: 1 });
  expect(duplicate).toBe(first);
  await expect(client.authorizedRequest(route, "POST", { revision: 2 })).rejects.toMatchObject({ status: 409 });
  expect(transport).toHaveBeenCalledTimes(2);
  finish(ok({ generated: true }));
  await expect(first).resolves.toEqual({ generated: true });
  const next = client.authorizedRequest(route, "POST", { revision: 2 });
  expect(transport).toHaveBeenCalledTimes(3);
  finish(ok({ generated: false }));
  await expect(next).resolves.toEqual({ generated: false });
});

it("uses the extended timeout for AI POSTs and clears pending requests after failure", async () => {
  vi.useFakeTimers();
  try {
    const transport = vi.fn((url: string, options: RequestInit) => url.endsWith("/auth/login")
      ? Promise.resolve(ok({ accessToken: "access", refreshToken: "refresh", account: { id: "a", status: "ACTIVE" } }))
      : new Promise<ReturnType<typeof ok>>((_, reject) => options.signal!.addEventListener("abort", () => reject(new Error("aborted")))));
    const client = new SessionClient("http://example.test", { read: async () => null, write: async () => {}, clear: async () => {} }, transport);
    await client.login("STUDENT", "student", "password");
    const first = client.authorizedRequest(route, "POST").catch(error => error);
    await vi.advanceTimersByTimeAsync(LEARNING_AI_TIMEOUT_MS - 1);
    expect(transport.mock.calls[1]![1].signal!.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await first).toBeInstanceOf(ApiError);
    const retry = client.authorizedRequest(route, "POST").catch(error => error);
    expect(transport).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(LEARNING_AI_TIMEOUT_MS);
    expect(await retry).toMatchObject({ status: 0 });
  } finally {
    vi.useRealTimers();
  }
});

it("cancels an in-flight circuit analysis without replaying it", async () => {
  const transport = vi.fn((url: string, options: RequestInit) => url.endsWith("/auth/login")
    ? Promise.resolve(ok({ accessToken: "access", refreshToken: "refresh", account: { id: "a", status: "ACTIVE" } }))
    : new Promise<ReturnType<typeof ok>>((_, reject) => options.signal!.addEventListener("abort", () => reject(new Error("cancelled")))));
  const client = new SessionClient("http://example.test", { read: async () => null, write: async () => {}, clear: async () => {} }, transport);
  await client.login("STUDENT", "student", "password");
  const controller = new AbortController();
  const request = client.authorizedRequest("/circuits/advisory/hybrid", "POST", { parts: [] }, controller.signal);
  controller.abort();
  await expect(request).rejects.toMatchObject({ status: 0 });
  expect(transport).toHaveBeenCalledTimes(2);
  await expect(client.authorizedRequest("/circuits/advisory/hybrid", "POST", {}, controller.signal)).rejects.toMatchObject({ status: 0 });
  expect(transport).toHaveBeenCalledTimes(2);
});

it("retains bounded circuit error details without exposing unrelated endpoint messages", async () => {
  const transport = vi.fn((url: string) => url.endsWith("/auth/login")
    ? Promise.resolve(ok({ accessToken: "access", refreshToken: "refresh", account: { id: "a", status: "ACTIVE" } }))
    : Promise.resolve({ ok: false, status: 409, json: async () => ({ message: "Circuit changed; reload it." }) }));
  const client = new SessionClient("http://example.test", { read: async () => null, write: async () => {}, clear: async () => {} }, transport);
  await client.login("STUDENT", "student", "password");
  await expect(client.authorizedRequest("/circuits/commands", "POST", {})).rejects.toMatchObject({ status: 409, detail: "Circuit changed; reload it." });
  const other = await client.authorizedRequest("/projects", "POST", {}).catch(error => error);
  expect(other.detail).toBeUndefined();
});
