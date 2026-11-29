import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AccessLogin } from "../../../shared/web/AccessLogin";
const state = vi.hoisted(() => ({
  login: vi.fn(),
  assign: vi.fn(),
  real: true,
  bridge: false,
  search: "",
  clearDemo: vi.fn(),
  prepare: vi.fn(),
}));
vi.mock("../../../shared/auth/web-session", async (load) => ({
  ...(await load()),
  apiMode: () => state.real,
  webClient: () => ({ login: state.login }),
  portalUrl: (role: string) => "https://" + role + ".example.test/login",
}));
vi.mock("../../../shared/web/demoSession", () => ({
  clearPendingDemo: state.clearDemo,
  installDemoBridge: vi.fn(() => () => {}),
  isDemoBridgeFrame: () => state.bridge,
  isDemoRole: (role: string) => ["student", "supervisor", "workshop", "department"].includes(role),
  prepareDemoSignIn: state.prepare,
}));
vi.mock("../../../frontend/student/src/lib/departmentUrl", () => ({ openDepartment: vi.fn() }));
vi.mock("../../../shared/web/LabAssistBrand", () => ({ LabAssistBrand: () => null }));
beforeEach(() => {
  state.real = true;
  state.bridge = false;
  state.search = "";
  state.clearDemo.mockReset();
  state.prepare
    .mockReset()
    .mockImplementation((role: string) => "https://demo.example.test/" + role);
  state.login.mockReset().mockResolvedValue({});
  state.assign.mockClear();
  const real = window;
  vi.stubGlobal(
    "window",
    new Proxy(real, {
      get(target, key) {
        if (key === "location")
          return { assign: state.assign, search: state.search, origin: "http://localhost" };
        const value = Reflect.get(target, key, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
it.each([
  ["student", "University email", "s12345678@stu.najah.edu", "STUDENT", "/"],
  ["supervisor", "University number", "1234", "SUPERVISOR", "/supervisor/dashboard"],
  ["workshop", "Employee number", "12345", "WORKSHOP_MANAGER", "/dashboard"],
  ["department", "University number", "0", "DEPARTMENT_HEAD", "/"],
] as const)(
  "web %s login validates and uses its role contract",
  async (role, label, identifier, code, home) => {
    render(<AccessLogin portalRole={role} />);
    fireEvent.change(screen.getByLabelText(label), { target: { value: identifier } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "Password123!" } });
    fireEvent.click(screen.getByLabelText("Show password"));
    expect((screen.getByLabelText("Password") as HTMLInputElement).type).toBe("text");
    fireEvent.click(screen.getByLabelText("Hide password"));
    fireEvent.submit(screen.getByRole("form", { name: "Workspace login" }));
    await waitFor(() => expect(state.login).toHaveBeenCalledWith(code, identifier, "Password123!"));
    await waitFor(() => expect(state.assign).toHaveBeenCalledWith(home));
    expect(screen.getByText("Forgot password?").getAttribute("href")).toContain("forgot-password");
  },
);
it.each([
  ["student", "University email"],
  ["supervisor", "University number"],
  ["workshop", "Employee number"],
] as const)("web %s rejects a malformed identifier without network", async (role, label) => {
  render(<AccessLogin portalRole={role} />);
  fireEvent.change(screen.getByLabelText(label), { target: { value: "invalid" } });
  fireEvent.submit(screen.getByRole("form", { name: "Workspace login" }));
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(state.login).not.toHaveBeenCalled();
});
it("web login failure retains input and permits retry", async () => {
  state.login.mockRejectedValueOnce({ status: 401 });
  render(<AccessLogin />);
  fireEvent.change(screen.getByLabelText("University email"), {
    target: { value: "s12345678@stu.najah.edu" },
  });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "Password123!" } });
  fireEvent.submit(screen.getByRole("form", { name: "Workspace login" }));
  await screen.findByRole("alert");
  expect((screen.getByLabelText("Password") as HTMLInputElement).value).toBe("Password123!");
  fireEvent.submit(screen.getByRole("form", { name: "Workspace login" }));
  await waitFor(() => expect(state.assign).toHaveBeenCalledWith("/"));
});
it("web cross-role selection navigates to the correct portal before submitting credentials", () => {
  render(<AccessLogin />);
  fireEvent.click(screen.getByRole("button", { name: "Supervisor" }));
  expect(state.assign).toHaveBeenCalledWith("https://supervisor.example.test/login");
  expect(state.login).not.toHaveBeenCalled();
});

it.each(["student", "supervisor", "workshop", "department"] as const)(
  "local demo %s preserves the pre-existing preview login",
  async (role) => {
    state.real = false;
    vi.useFakeTimers();
    render(<AccessLogin portalRole={role} />);
    fireEvent.click(screen.getByText(/Use demo details/));
    fireEvent.submit(screen.getByRole("form", { name: "Workspace login" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });
    expect(screen.getByText("Demo ready")).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(650);
    });
    vi.useRealTimers();
  },
);
it("local demo invalid credentials remain on the login page", () => {
  state.real = false;
  render(<AccessLogin />);
  fireEvent.change(screen.getByLabelText("University email"), {
    target: { value: "wrong@example.test" },
  });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "wrong" } });
  fireEvent.submit(screen.getByRole("form", { name: "Workspace login" }));
  expect(screen.getByRole("alert")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Supervisor" }));
  expect((screen.getByLabelText("Password") as HTMLInputElement).value).toBe("");
});

it("local demo logout preserves saved records and reports unavailable storage", () => {
  state.real = false;
  state.search = "?role=student&signedOut=1";
  const first = render(<AccessLogin />);
  expect(screen.getByRole("status").textContent).toContain("Signed out");
  expect(state.clearDemo).toHaveBeenCalledWith("student");
  first.unmount();
  state.clearDemo.mockImplementation(() => {
    throw Error("blocked");
  });
  render(<AccessLogin />);
  expect(screen.getByRole("alert").textContent).toContain("storage is unavailable");
});
it("local demo bridge does not expose a second login UI", () => {
  state.real = false;
  state.bridge = true;
  const { container } = render(<AccessLogin />);
  expect(container.textContent).toBe("");
});
it.each([new Error("storage blocked"), null])(
  "local demo navigation failure returns to the login form (%#)",
  async (error) => {
    state.real = false;
    state.prepare.mockImplementation(() => {
      throw error;
    });
    vi.useFakeTimers();
    render(<AccessLogin />);
    fireEvent.click(screen.getByText(/Use demo details/));
    fireEvent.submit(screen.getByRole("form", { name: "Workspace login" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1750);
    });
    expect(screen.getByRole("alert")).toBeTruthy();
  },
);
