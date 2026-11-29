import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  NativeSessionProvider,
  useNativeSession,
  sessionHome,
} from "../../../mobile/src/state/NativeSession";
const state = vi.hoisted(() => ({
  language: "en",
  demo: false,
  path: "/native",
  account: null as any,
  restore: vi.fn(),
  me: vi.fn(),
  logout: vi.fn(),
  login: vi.fn(),
  refreshAccess: vi.fn(),
  getAccessToken: vi.fn(),
  getCurrentAccount: vi.fn(),
  getItem: vi.fn(),
  setItem: vi.fn(),
  removeItem: vi.fn(),
  listener: null as any,
}));
vi.mock("react-native", async () => ({
  ...(await import("./native-primitives")),
  AppState: {
    addEventListener: (_event: string, callback: any) => {
      state.listener = callback;
      return { remove: vi.fn() };
    },
  },
}));
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: { getItem: state.getItem, setItem: state.setItem, removeItem: state.removeItem },
}));
vi.mock("expo-router", () => ({
  usePathname: () => state.path,
  Redirect: ({ href }: any) => <p>Redirect:{href}</p>,
}));
vi.mock("@/i18n", () => ({ useLanguage: () => ({ language: state.language }) }));
vi.mock("@/components", () => import("./native-primitives"));
vi.mock("@/features/auth/client", () => ({
  get demoMode() {
    return state.demo;
  },
  authMessage: () => "Offline retry",
  roleCodes: {
    student: "STUDENT",
    supervisor: "SUPERVISOR",
    workshop: "WORKSHOP_MANAGER",
    department: "DEPARTMENT_HEAD",
  },
  authClient: {
    get account() {
      return state.account;
    },
    restore: state.restore,
    me: state.me,
    logout: state.logout,
    login: state.login,
    refreshAccess: state.refreshAccess,
    getAccessToken: state.getAccessToken,
    getCurrentAccount: state.getCurrentAccount,
  },
}));
const student = { id: "student", role: "STUDENT", status: "ACTIVE" };
function Consumer() {
  const session = useNativeSession();
  return (
    <>
      <p>Workspace:{session.account?.id ?? "empty"}</p>
      <button onClick={() => void session.signOut()}>Sign out</button>
      <button onClick={() => void session.signIn("student")}>Sign in</button>
      <button
        onClick={() => {
          void session.marketSession.getAccessToken();
          void session.marketSession.getCurrentUser();
          session.marketSession.onUnauthorized?.();
        }}
      >
        Market session
      </button>
    </>
  );
}
const mount = () =>
  render(
    <NativeSessionProvider>
      <Consumer />
    </NativeSessionProvider>,
  );
beforeEach(() => {
  state.language = "en";
  state.demo = false;
  state.path = "/native";
  state.account = student;
  for (const key of [
    "restore",
    "me",
    "logout",
    "login",
    "refreshAccess",
    "getAccessToken",
    "getCurrentAccount",
    "getItem",
    "setItem",
    "removeItem",
  ] as const)
    state[key].mockReset();
  state.restore.mockResolvedValue(student);
  state.me.mockResolvedValue(student);
  state.login.mockResolvedValue(student);
});
afterEach(cleanup);
it.each([
  ["STUDENT", "/native", "student"],
  ["SUPERVISOR", "/native/supervisor/dashboard", "supervisor"],
  ["WORKSHOP_MANAGER", "/native/workshop/dashboard", "workshop"],
  ["DEPARTMENT_HEAD", "/native/department", "department"],
] as const)("native restores %s and redirects other role routes", async (role, home, localRole) => {
  state.path = "/native/login";
  state.restore.mockResolvedValue({ ...student, role });
  mount();
  await screen.findByText("Redirect:" + home);
  expect(sessionHome(localRole)).toBe(home);
});
it("native signs out, signs in and delegates current market credentials to the session", async () => {
  mount();
  await screen.findByText("Workspace:student");
  fireEvent.click(screen.getByText("Market session"));
  expect(state.getAccessToken).toHaveBeenCalled();
  expect(state.getCurrentAccount).toHaveBeenCalled();
  expect(state.refreshAccess).toHaveBeenCalled();
  fireEvent.click(screen.getByText("Sign out"));
  await screen.findByText("Redirect:/native/login");
  expect(state.logout).toHaveBeenCalled();
});
it("native public login can sign in while unauthenticated", async () => {
  state.path = "/native/activate";
  state.restore.mockResolvedValue(null);
  mount();
  await screen.findByText("Workspace:empty");
  fireEvent.click(screen.getByText("Sign in"));
  await screen.findByText("Workspace:student");
  expect(state.login).toHaveBeenCalledWith("STUDENT", "", "");
});
it.each(["en", "ar"])("native offline restore recovers with Retry (%s)", async (language) => {
  state.language = language;
  state.restore.mockRejectedValueOnce({ status: 0 });
  mount();
  await screen.findByRole("alert");
  fireEvent.click(screen.getByText(language === "ar" ? "إعادة المحاولة" : "Retry"));
  await screen.findByText("Workspace:student");
});
it("native offline state allows local logout", async () => {
  state.restore.mockRejectedValueOnce({ status: 0 });
  mount();
  await screen.findByRole("alert");
  fireEvent.click(screen.getByText("Log out"));
  await screen.findByText("Redirect:/native/login");
});
it.each([401, 0])(
  "native checks the account on app resume and handles status %s",
  async (status) => {
    mount();
    await screen.findByText("Workspace:student");
    state.me.mockRejectedValueOnce({ status });
    await act(async () => state.listener("active"));
    if (status === 401) await screen.findByText("Redirect:/native/login");
    else await screen.findByRole("alert");
  },
);
it("native ignores another account response and inactive state", async () => {
  mount();
  await screen.findByText("Workspace:student");
  await act(async () => state.listener("background"));
  expect(state.me).not.toHaveBeenCalled();
  state.me.mockResolvedValue({ id: "other", role: "STUDENT" });
  await act(async () => state.listener("active"));
  expect(screen.getByText("Workspace:student")).toBeTruthy();
});
it("native demo uses only the local role and never API credentials", async () => {
  state.demo = true;
  state.getItem.mockResolvedValue("student");
  mount();
  await screen.findByText("Workspace:empty");
  fireEvent.click(screen.getByText("Market session"));
  expect(state.getAccessToken).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Sign in"));
  await waitFor(() => expect(state.setItem).toHaveBeenCalled());
  fireEvent.click(screen.getByText("Sign out"));
  await waitFor(() => expect(state.removeItem).toHaveBeenCalled());
  expect(state.login).not.toHaveBeenCalled();
});
it("native invalid saved demo role redirects to login", async () => {
  state.demo = true;
  state.getItem.mockResolvedValue("invalid");
  mount();
  await screen.findByText("Redirect:/native/login");
});
it("native redirects mismatching protected roles to their own home", async () => {
  state.path = "/native/workshop/dashboard";
  mount();
  await screen.findByText("Redirect:/native");
});
it("native context refuses use outside its provider", () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  expect(() => render(<Consumer />)).toThrow("NativeSessionProvider missing");
  error.mockRestore();
});
