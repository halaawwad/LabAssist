import { it, expect } from "vitest";
import { SessionClient, ApiError } from "../../../../shared/auth/session-client";
import { circuitFailure } from "../../../../shared/circuits/contracts";
const store = { read: async () => null, write: async () => {}, clear: async () => {} };
it("shows the circuit validation detail while keeping account errors generic", async () => {
  const client = new SessionClient("http://test", store, async () => ({
    ok: false,
    status: 400,
    json: async () => ({ message: "Pin name does not match the verified endpoint" }),
  }));
  let error: unknown;
  try {
    await client.publicRequest("/circuits/commands", {});
  } catch (e) {
    error = e;
  }
  expect(error).toBeInstanceOf(ApiError);
  expect(circuitFailure(error)).toContain("Pin name");
  try {
    await client.publicRequest("/accounts", {});
  } catch (e) {
    expect((e as ApiError).detail).toBeUndefined();
    expect((e as Error).message).toBe("Account request failed (400)");
  }
});
it("distinguishes permission, conflict and connection failures without claiming the edits were saved", () => {
  expect(circuitFailure({ status: 403 })).toContain("read only");
  expect(circuitFailure({ status: 409 })).toContain("independent copy");
  expect(circuitFailure({ status: 0 })).toContain("retry");
  expect(circuitFailure({ status: 401 })).toContain("Sign in");
});
