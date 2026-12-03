import { afterEach, expect, it, vi } from "vitest";
import { ApiError, SessionClient } from "../../../shared/auth/session-client";
const account = {
  id: "student",
  role: "STUDENT",
  status: "ACTIVE",
  fullName: "Test",
  email: "s12345678@stu.najah.edu",
} as const;
const session = (n = 1) => ({ account, accessToken: `access-${n}`, refreshToken: `refresh-${n}` });
const response = (status: number, body: unknown) => ({
  ok: status < 400,
  status,
  json: async () => body,
});
function fixture(transport: any, initial: string | null = null) {
  let saved = initial;
  const store = {
    read: vi.fn(async () => saved),
    write: vi.fn(async (v: string) => {
      saved = v;
    }),
    clear: vi.fn(async () => {
      saved = null;
    }),
  };
  return {
    client: new SessionClient("http://api.test", store, transport),
    store,
    get saved() {
      return saved;
    },
  };
}
afterEach(() => vi.useRealTimers());
it("starts unauthenticated without sending protected requests", async () => {
  const transport = vi.fn();
  const { client } = fixture(transport);
  expect(await client.getAccessToken()).toBeNull();
  expect(await client.getCurrentAccount()).toBeNull();
  await expect(client.authorizedRequest("/accounts")).rejects.toMatchObject({ status: 401 });
  expect(transport).not.toHaveBeenCalled();
  await client.logout();
});
it("restores once for parallel identity reads and exposes the rotated token only in memory", async () => {
  const transport = vi.fn(async () => response(201, session()));
  const f = fixture(transport, "previous");
  expect(await Promise.all([f.client.getAccessToken(), f.client.getCurrentAccount()])).toEqual([
    "access-1",
    account,
  ]);
  expect(transport).toHaveBeenCalledTimes(1);
  expect(await f.client.getCurrentAccount()).toEqual(account);
  await f.client.refreshAccess();
  expect(transport).toHaveBeenCalledTimes(2);
});
it.each([
  null,
  {},
  { accessToken: "x" },
  { ...session(), refreshToken: "" },
  { ...session(), account: {} },
  { ...session(), account: { ...account, status: "DISABLED" } },
])("rejects malformed session %#", async (body) => {
  const f = fixture(async () => response(201, body));
  await expect(f.client.login("STUDENT", "id", "pw")).rejects.toMatchObject({ status: 401 });
  expect(f.saved).toBeNull();
  expect(f.client.account).toBeNull();
});
it.each([null, {}, { requestId: 12 }])(
  "retains HTTP status for a nonstandard error response %#",
  async (body) => {
    const f = fixture(async () => response(503, body));
    await expect(f.client.publicRequest("/auth/forgot-password", {})).rejects.toMatchObject({
      status: 503,
    });
  },
);
it("retains HTTP status when an error body is not JSON", async () => {
  const f = fixture(async () => ({
    ok: false,
    status: 502,
    json: async () => {
      throw Error("HTML proxy");
    },
  }));
  await expect(f.client.me()).rejects.toMatchObject({ status: 502 });
});
it("aborts stalled requests after fifteen seconds without replaying writes", async () => {
  vi.useFakeTimers();
  const transport = vi.fn(
    (_url, options) =>
      new Promise((_resolve, reject) =>
        options.signal.addEventListener("abort", () => reject(Error("aborted"))),
      ),
  );
  const f = fixture(transport);
  const request = f.client.publicRequest("/auth/forgot-password", {});
  const assertion = expect(request).rejects.toMatchObject({ status: 0 });
  await vi.advanceTimersByTimeAsync(15000);
  await assertion;
  expect(transport).toHaveBeenCalledTimes(1);
});
it("fails safely when the API URL is absent", async () => {
  const f = fixture(vi.fn());
  const client = new SessionClient("", f.store);
  await expect(client.publicRequest("/auth/login", {})).rejects.toMatchObject({ status: 0 });
});
it("does not revive a session when login returns after logout", async () => {
  let finish!: (value: any) => void;
  const f = fixture(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const pending = f.client.login("STUDENT", "id", "pw");
  const assertion = expect(pending).rejects.toMatchObject({ status: 401 });
  await f.client.logout();
  finish(response(201, session()));
  await assertion;
  expect(f.saved).toBeNull();
});
it("clears a token write that finishes after logout", async () => {
  let finish!: () => void;
  const f = fixture(async () => response(201, session()));
  f.store.write.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const pending = f.client.login("STUDENT", "id", "pw");
  const assertion = expect(pending).rejects.toMatchObject({ status: 401 });
  await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
  await f.client.logout();
  finish();
  await assertion;
  expect(f.store.clear).toHaveBeenCalledTimes(2);
  expect(f.client.account).toBeNull();
});
it("shares a pending logout and delays the next sign in until revocation finishes", async () => {
  let finish!: (value: any) => void;
  let logins = 0;
  const transport = vi.fn(async (url: string) =>
    url.endsWith("/login")
      ? response(201, session(++logins))
      : new Promise((resolve) => {
          finish = resolve;
        }),
  );
  const f = fixture(transport);
  await f.client.login("STUDENT", "id", "pw");
  const leaving = f.client.logout();
  expect(f.client.logout()).toBe(leaving);
  const entering = f.client.login("STUDENT", "id", "pw");
  await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
  expect(logins).toBe(1);
  finish(response(201, {}));
  await leaving;
  await entering;
  expect(f.saved).toBe("refresh-2");
});
it("rejects a protected response that arrives after logout", async () => {
  let finish!: (value: any) => void;
  const f = fixture(async (url: string) =>
    url.endsWith("/login")
      ? response(201, session())
      : url.endsWith("/logout")
        ? response(201, {})
        : new Promise((resolve) => {
            finish = resolve;
          }),
  );
  await f.client.login("STUDENT", "id", "pw");
  const pending = f.client.authorizedRequest("/accounts");
  const assertion = expect(pending).rejects.toMatchObject({ status: 401 });
  await f.client.logout();
  finish(response(200, [account]));
  await assertion;
});
it.each([400, 401])("clears rejected refresh credentials with status %s", async (status) => {
  const f = fixture(async () => response(status, {}), "old");
  expect(await f.client.restore()).toBeNull();
  expect(f.saved).toBeNull();
});
it("does not clear a newer login when an obsolete refresh is rejected", async () => {
  let finish!: (value: any) => void;
  const f = fixture(
    async (url: string) =>
      url.endsWith("/login")
        ? response(201, session(2))
        : new Promise((resolve) => {
            finish = resolve;
          }),
    "old",
  );
  const pending = f.client.restore();
  await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
  await f.client.login("STUDENT", "id", "pw");
  finish(response(401, {}));
  expect(await pending).toBeNull();
  expect(f.saved).toBe("refresh-2");
});
it("retains safe correlation IDs and rejects unsafe ones", () => {
  expect(new ApiError(500, "7c195459-977d-449d-aab2-5cc71a724574").requestId).toBeTruthy();
  expect(new ApiError(500, "unsafe").requestId).toBeUndefined();
  expect(new ApiError(0).message).toContain("Connection");
});
it("does not return a stale identity when me finishes after logout", async () => {
  let finish!: (value: any) => void;
  const f = fixture(async (url: string) =>
    url.endsWith("/login")
      ? response(201, session())
      : url.endsWith("/logout")
        ? response(201, {})
        : new Promise((resolve) => {
            finish = resolve;
          }),
  );
  await f.client.login("STUDENT", "id", "pw");
  const pending = f.client.me();
  const assertion = expect(pending).rejects.toMatchObject({ status: 401 });
  await f.client.logout();
  finish(response(200, account));
  await assertion;
  expect(f.client.account).toBeNull();
});
it("me refreshes expired access once for parallel identity checks", async () => {
  let rotations = 0;
  const transport = vi.fn(async (url: string, options: RequestInit) => {
    if (url.endsWith("/login")) return response(201, session());
    if (url.endsWith("/refresh")) {
      rotations++;
      await Promise.resolve();
      return response(201, session(2));
    }
    return (options.headers as Record<string, string>).Authorization === "Bearer access-2"
      ? response(200, account)
      : response(401, {});
  });
  const f = fixture(transport);
  await f.client.login("STUDENT", "id", "pw");
  expect(await Promise.all([f.client.me(), f.client.me()])).toEqual([account, account]);
  expect(rotations).toBe(1);
  expect(f.saved).toBe("refresh-2");
});
it("me refuses an expired session when no refresh credential remains", async () => {
  const f = fixture(async () => response(401, {}));
  await expect(f.client.me()).rejects.toMatchObject({ status: 401 });
  expect(f.client.account).toBeNull();
});

it.each(['preview', 'transcribe'])('allows AI %s its provider timeout, but still aborts stalled requests', async (action) => {
  vi.useFakeTimers();
  let signal: AbortSignal | undefined;
  const transport = vi.fn((_url, options) => new Promise((_resolve, reject) => {
    signal = options.signal;
    options.signal.addEventListener('abort', () => reject(Error('aborted')));
  }));
  const f = fixture(transport);
  const pending = f.client.publicRequest('/projects/project-id/purchase-assistant/' + action, {});
  const assertion = expect(pending).rejects.toMatchObject({ status: 0 });
  await vi.advanceTimersByTimeAsync(30001);
  expect(signal?.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(14999);
  await assertion;
  expect(transport).toHaveBeenCalledTimes(1);
});
