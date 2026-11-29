import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import NativeLogin from "../../../mobile/src/app/native/login";
const state = vi.hoisted(() => ({
  language: "en",
  demo: false,
  motion: false,
  signIn: vi.fn(),
  selectRole: vi.fn(),
  replace: vi.fn(),
  push: vi.fn(),
}));
vi.mock("@/components", () => import("./native-primitives"));
vi.mock("@/components/MobileInput", () => import("./native-primitives"));
vi.mock("@/components/TouchTarget", () => import("./native-primitives"));
vi.mock("@/components/MobileModal", () => import("./native-primitives"));
vi.mock("react-native-safe-area-context", () => import("./native-primitives"));
vi.mock("@/components/LabAssistBrand", () => ({ LabAssistBrand: () => null }));
vi.mock("@/i18n", () => ({
  useLanguage: () => ({ language: state.language }),
  directionStyle: () => ({}),
}));
vi.mock("@/state/Preferences", () => ({
  usePreferences: () => ({ preferences: { motion: state.motion } }),
}));
vi.mock("@/state/WorkspaceProvider", () => ({
  useWorkspace: () => ({ selectRole: state.selectRole }),
}));
vi.mock("@/native/router", () => ({ router: { replace: state.replace, push: state.push } }));
vi.mock("@/state/NativeSession", () => ({
  useNativeSession: () => ({ signIn: state.signIn }),
  sessionHome: (r: string) => (r === "student" ? "/native" : "/native/" + r),
}));
vi.mock("@/features/auth/client", () => ({
  get demoMode() {
    return state.demo;
  },
  authMessage: () => "Sign in failed",
}));
vi.mock("lucide-react-native", () =>
  Object.fromEntries(
    [
      "ArrowRight",
      "Check",
      "ChevronDown",
      "Eye",
      "EyeOff",
      "GraduationCap",
      "LockKeyhole",
      "Mail",
      "ShieldCheck",
      "UserRound",
      "Wrench",
      "X",
      "Zap",
    ].map((n) => [n, () => null]),
  ),
);
vi.mock("react-native-svg", () => ({
  default: ({ children }: any) => <div>{children}</div>,
  Circle: () => null,
  Path: () => null,
  Rect: () => null,
}));
beforeEach(() => {
  state.language = "en";
  state.demo = false;
  state.motion = false;
  state.signIn.mockReset().mockResolvedValue(undefined);
  state.selectRole.mockClear();
  state.replace.mockClear();
  state.push.mockClear();
  vi.stubGlobal("require", () => 0);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function choose(role: string, ar = false) {
  fireEvent.click(screen.getByLabelText(ar ? "اختيار الدور" : "Choose your role"));
  fireEvent.click(screen.getByRole("radio", { name: new RegExp(role) }));
}
it.each([
  ["Student", "student", "s12345678@stu.najah.edu"],
  ["Supervisor", "supervisor", "1234"],
  ["Workshop Manager", "workshop", "12345"],
  ["Department Head", "department", "0"],
] as const)("native %s login keeps role and route consistent", async (label, role, identifier) => {
  render(<NativeLogin />);
  choose(label);
  fireEvent.change(screen.getByLabelText("Account"), { target: { value: identifier } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "Password123!" } });
  fireEvent.click(screen.getByLabelText("Show password"));
  fireEvent.click(screen.getByLabelText("Hide password"));
  fireEvent.click(screen.getByText("Log in"));
  await waitFor(() => expect(state.signIn).toHaveBeenCalledWith(role, identifier, "Password123!"));
  await waitFor(() =>
    expect(state.replace).toHaveBeenCalledWith(role === "student" ? "/native" : "/native/" + role),
  );
  if (role === "department") expect(state.selectRole).not.toHaveBeenCalled();
  else expect(state.selectRole).toHaveBeenCalledWith(role);
});
it.each([
  ["Student", "student"],
  ["Supervisor", "supervisor"],
  ["Workshop Manager", "workshop"],
  ["Department Head", "department"],
] as const)("native %s rejects invalid identifier before sign in", async (label) => {
  render(<NativeLogin />);
  choose(label);
  fireEvent.change(screen.getByLabelText("Account"), { target: { value: "invalid" } });
  fireEvent.click(screen.getByText("Log in"));
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(state.signIn).not.toHaveBeenCalled();
});
it("native Arabic login shows failure without losing entered details and retries", async () => {
  state.language = "ar";
  state.motion = true;
  state.signIn.mockRejectedValueOnce({ status: 401 });
  render(<NativeLogin />);
  fireEvent.change(screen.getByLabelText("الحساب"), {
    target: { value: "s12345678@stu.najah.edu" },
  });
  fireEvent.change(screen.getByLabelText("كلمة المرور"), { target: { value: "Password123!" } });
  fireEvent.click(screen.getByLabelText("إظهار كلمة المرور"));
  fireEvent.click(screen.getByLabelText("إخفاء كلمة المرور"));
  fireEvent.click(screen.getByText("تسجيل الدخول"));
  await screen.findByText("Sign in failed");
  fireEvent.click(screen.getByText("تسجيل الدخول"));
  await waitFor(() => expect(state.replace).toHaveBeenCalled());
});
it("native role chooser closes and links to password recovery", () => {
  render(<NativeLogin />);
  fireEvent.click(screen.getByLabelText("Choose your role"));
  fireEvent.click(screen.getAllByLabelText("Close role chooser")[0]);
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByText("Forgot password?"));
  expect(state.push).toHaveBeenCalledWith("/native/forgot-password");
});
it("native blocks a second submit while the first login is unresolved", async () => {
  let finish!: () => void;
  state.signIn.mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  render(<NativeLogin />);
  fireEvent.change(screen.getByLabelText("Account"), {
    target: { value: "s12345678@stu.najah.edu" },
  });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "Password123!" } });
  fireEvent.keyDown(screen.getByLabelText("Password"), { key: "Enter" });
  fireEvent.keyDown(screen.getByLabelText("Password"), { key: "Enter" });
  expect(state.signIn).toHaveBeenCalledTimes(1);
  await act(async () => finish());
});

it.each(["en", "ar"])(
  "native demo login covers local validation, failure and retry (%s)",
  async (language) => {
    state.demo = true;
    state.language = language;
    const ar = language === "ar";
    render(<NativeLogin />);
    fireEvent.click(screen.getByText(ar ? "جرّب بيانات الدخول التجريبية" : "Try with demo details"));
    fireEvent.change(screen.getByLabelText(ar ? "كلمة المرور" : "Password"), {
      target: { value: "wrong" },
    });
    fireEvent.click(screen.getByText(ar ? "تسجيل الدخول" : "Log in"));
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(state.signIn).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText(ar ? "جرّب بيانات الدخول التجريبية" : "Try with demo details"));
    state.signIn.mockRejectedValueOnce(Error("storage unavailable"));
    fireEvent.click(screen.getByText(ar ? "تسجيل الدخول" : "Log in"));
    await screen.findByRole("alert");
    fireEvent.change(screen.getByLabelText(ar ? "الحساب" : "Account"), {
      target: { value: "noor@demo.com" },
    });
    fireEvent.click(screen.getByText(ar ? "تسجيل الدخول" : "Log in"));
    await waitFor(() => expect(state.replace).toHaveBeenCalled());
  },
);
it("native focuses the password field and closes the role sheet using Escape", () => {
  render(<NativeLogin />);
  fireEvent.keyDown(screen.getByLabelText("Account"), { key: "Enter" });
  expect(document.activeElement).toBe(screen.getByLabelText("Password"));
  fireEvent.click(screen.getByLabelText("Choose your role"));
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByLabelText("Choose your role"));
  fireEvent.click(screen.getAllByLabelText("Close role chooser")[1]);
  expect(screen.queryByRole("dialog")).toBeNull();
});
