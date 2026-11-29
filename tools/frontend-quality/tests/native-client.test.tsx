import { afterEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  os: "ios",
  host: "192.0.2.5:8081",
  get: vi.fn(),
  set: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("react-native", () => ({
  Platform: {
    get OS() {
      return state.os;
    },
  },
}));
vi.mock("expo-constants", () => ({
  default: {
    get expoConfig() {
      return state.host ? { hostUri: state.host } : undefined;
    },
  },
}));
vi.mock("expo-secure-store", () => ({
  getItemAsync: state.get,
  setItemAsync: state.set,
  deleteItemAsync: state.remove,
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
}));
const account = { id: "student", role: "STUDENT", status: "ACTIVE" };
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
  state.get.mockReset();
  state.set.mockReset();
  state.remove.mockReset();
  sessionStorage.clear();
});
async function load(os: string, dev: boolean, url?: string) {
  state.os = os;
  vi.stubGlobal("__DEV__", dev);
  vi.stubEnv("EXPO_PUBLIC_API_URL", url ?? "");
  vi.resetModules();
  return import("../../../mobile/src/features/auth/client");
}
it.each(["ios", "web"])("native client persists only refresh credentials on %s", async (os) => {
  const fetcher = vi.fn(async () => ({
    ok: true,
    status: 201,
    json: async () => ({ account, accessToken: "private-access", refreshToken: "private-refresh" }),
  }));
  vi.stubGlobal("fetch", fetcher);
  const { authClient, apiUrl } = await load(os, true);
  expect(apiUrl).toBe(os === "ios" ? "http://192.0.2.5:3100/v1" : "http://127.0.0.1:3100/v1");
  await authClient.login("STUDENT", "id", "not-persisted");
  if (os === "ios")
    expect(state.set).toHaveBeenCalledWith("labassist.refresh.v1", "private-refresh", {
      keychainAccessible: 6,
    });
  else expect(sessionStorage.getItem("labassist.refresh.v1")).toBe("private-refresh");
  await authClient.logout();
  if (os === "ios") expect(state.remove).toHaveBeenCalledWith("labassist.refresh.v1");
  else expect(sessionStorage.getItem("labassist.refresh.v1")).toBeNull();
});
it("native restores SecureStore material and keeps it on network failure", async () => {
  state.get.mockResolvedValue("kept-refresh");
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(Error("offline")));
  const { authClient } = await load("ios", true);
  await expect(authClient.restore()).rejects.toMatchObject({ status: 0 });
  expect(state.get).toHaveBeenCalledWith("labassist.refresh.v1");
  expect(state.remove).not.toHaveBeenCalled();
});
it("native production requires explicit API configuration, trims its URL and supports demo configuration", async () => {
  let client = await load("ios", false);
  expect(client.apiUrl).toBe("");
  await expect(client.authClient.publicRequest("/auth/login", {})).rejects.toMatchObject({
    status: 0,
  });
  vi.stubEnv("EXPO_PUBLIC_AUTH_MODE", "demo");
  client = await load("ios", false, "https://api.example.test/v1/");
  expect(client.demoMode).toBe(true);
  expect(client.apiUrl).toBe("https://api.example.test/v1/");
});
it("native development falls back to loopback when no Expo host exists", async () => {
  state.host = "";
  const { apiUrl } = await load("ios", true);
  expect(apiUrl).toBe("http://127.0.0.1:3100/v1");
  state.host = "192.0.2.5:8081";
});
it.each([0, 400, 401, 429, 500])(
  "native auth status %s has Arabic and English copy",
  async (status) => {
    const { authMessage } = await load("ios", true);
    for (const ar of [false, true]) expect(authMessage({ status }, ar)).toBeTruthy();
    expect(authMessage(undefined, false)).toContain("Could not");
  },
);
it("web preview handles absence of sessionStorage on initial read and logout", async () => {
  const original = sessionStorage;
  vi.stubGlobal("sessionStorage", undefined);
  const { authClient } = await load("web", true);
  expect(await authClient.restore()).toBeNull();
  await authClient.logout();
  vi.stubGlobal("sessionStorage", original);
});
