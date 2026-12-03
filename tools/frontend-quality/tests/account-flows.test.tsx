import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { WebSessionBoundary } from "../../../shared/auth/WebSessionBoundary";
import { WebAccountAccess } from "../../../shared/auth/WebAccountAccess";
import { useAccountAdmin } from "../../../shared/auth/useAccountAdmin";
import { roleCode, webClient, type WebRole } from "../../../shared/auth/web-session";
import { AccountAdministration } from "../../../frontend/department/src/components/AccountAdministration";
const roles: WebRole[] = ["student", "supervisor", "workshop", "department"];
const client = {
  account: null,
  restore: vi.fn(),
  me: vi.fn(),
  logout: vi.fn(),
  publicRequest: vi.fn(),
  authorizedRequest: vi.fn(),
};
vi.mock("../../../shared/auth/web-session", async (load) => ({
  ...(await load()),
  webClient: vi.fn(),
}));
const row = {
  id: "student",
  role: "STUDENT",
  status: "ACTIVE",
  fullName: "Test student",
  email: "s12345678@stu.najah.edu",
  universityNumber: "12345678",
};
beforeEach(() => {
  vi.mocked(webClient).mockReturnValue(client as never);
  client.account = null;
  client.authorizedRequest.mockResolvedValue([row]);
  window.history.replaceState({}, "", "/");
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});
describe.each(roles)("%s account boundary", (role) => {
  const env = { VITE_AUTH_MODE: "api" };
  it("renders only after the server restores the matching role", async () => {
    client.restore.mockResolvedValue({ ...row, role: roleCode[role] });
    render(
      <WebSessionBoundary role={role} env={env}>
        <p>Private workspace</p>
      </WebSessionBoundary>,
    );
    await screen.findByText("Private workspace");
    expect(client.restore).toHaveBeenCalledTimes(1);
  });
  it("preserves the access boundary on a network failure and recovers on Retry", async () => {
    client.restore
      .mockRejectedValueOnce({ status: 0 })
      .mockResolvedValue({ ...row, role: roleCode[role] });
    render(
      <WebSessionBoundary role={role} env={env}>
        <p>Private workspace</p>
      </WebSessionBoundary>,
    );
    await screen.findByRole("alert");
    expect(screen.queryByText("Private workspace")).toBeNull();
    fireEvent.click(screen.getByText("Retry"));
    await screen.findByText("Private workspace");
  });
  it("does not expose workspace content for another role", async () => {
    const other = role === "student" ? "SUPERVISOR" : "STUDENT";
    const replace = vi.fn();
    const real = window;
    vi.stubGlobal(
      "window",
      new Proxy(real, {
        get(target, key) {
          if (key === "location") return { replace, origin: "http://localhost", search: "" };
          const value = Reflect.get(target, key, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      }),
    );
    client.restore.mockResolvedValue({ ...row, role: other });
    render(
      <WebSessionBoundary role={role} env={env}>
        <p>Private workspace</p>
      </WebSessionBoundary>,
    );
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
    expect(screen.queryByText("Private workspace")).toBeNull();
  });
});
describe("account activation and recovery forms", () => {
  it("submits activation credentials only after matching password validation", async () => {
    window.history.replaceState({}, "", "/activate?token=" + "a".repeat(43));
    client.publicRequest.mockResolvedValue({ ok: true });
    render(<WebAccountAccess mode="activate" />);
    fireEvent.change(screen.getByLabelText("University email"), { target: { value: row.email } });
    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "ExamplePassword123!" },
    });
    fireEvent.change(screen.getByLabelText("Confirm password"), {
      target: { value: "DifferentPassword123!" },
    });
    fireEvent.submit(screen.getByLabelText("New password").closest("form")!);
    await screen.findByRole("alert");
    expect(client.publicRequest).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Confirm password"), {
      target: { value: "ExamplePassword123!" },
    });
    fireEvent.submit(screen.getByLabelText("New password").closest("form")!);
    await screen.findByText("Saved. You can now sign in.");
    expect(client.publicRequest).toHaveBeenCalledWith("/auth/activate", {
      token: "a".repeat(43),
      email: row.email,
      password: "ExamplePassword123!",
    });
  });
  it("retains form input after a rejected reset link", async () => {
    window.history.replaceState({}, "", "/reset-password?token=" + "b".repeat(43));
    client.publicRequest.mockRejectedValue({ status: 400 });
    render(<WebAccountAccess mode="reset-password" />);
    for (const label of ["New password", "Confirm password"])
      fireEvent.change(screen.getByLabelText(label), { target: { value: "ExamplePassword123!" } });
    fireEvent.submit(screen.getByLabelText("New password").closest("form")!);
    await screen.findByRole("alert");
    expect((screen.getByLabelText("New password") as HTMLInputElement).value).toBe(
      "ExamplePassword123!",
    );
  });
});
describe("Head account administration", () => {
  it("creates an account without offering account disable or reactivation", async () => {
    render(<AccountAdministration onAccounts={() => {}} />);
    await screen.findByText("Test student");
    fireEvent.click(screen.getByText("Add account"));
    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "New student" } });
    fireEvent.change(screen.getByLabelText("University number"), { target: { value: "12345679" } });
    fireEvent.click(screen.getByText("Save"));
    await waitFor(() =>
      expect(client.authorizedRequest).toHaveBeenCalledWith("/accounts", "POST", {
        role: "STUDENT",
        fullName: "New student",
        universityNumber: "12345679",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByRole("button", { name: "Disable" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Enable" })).toBeNull();
  });
  it("renders server accounts and filters their identity", async () => {
    render(<AccountAdministration onAccounts={() => {}} />);
    await screen.findByText("Test student");
    expect(client.authorizedRequest).toHaveBeenCalledWith("/accounts");
    expect(screen.getByText(row.email)).toBeTruthy();
  });
  it("does not retry an ambiguous save until accounts are reloaded", async () => {
    const { result } = renderHook(() => useAccountAdmin(client as never));
    await waitFor(() => expect(result.current.ready).toBe(true));
    client.authorizedRequest.mockRejectedValueOnce({ status: 0 });
    await act(async () => {
      await result.current.create({
        role: "STUDENT",
        fullName: "Test",
        universityNumber: "12345679",
      });
    });
    expect(result.current.ready).toBe(false);
    const count = client.authorizedRequest.mock.calls.length;
    await act(async () => {
      await result.current.create({
        role: "STUDENT",
        fullName: "Test",
        universityNumber: "12345679",
      });
    });
    expect(client.authorizedRequest).toHaveBeenCalledTimes(count);
    await act(async () => {
      await result.current.reload();
    });
    expect(result.current.ready).toBe(true);
  });
});

describe("complete account form states", () => {
  it.each(["activate", "reset-password", "forgot-password"] as const)(
    "submits %s in Arabic with duplicate-submit protection",
    async (mode) => {
      window.history.replaceState({}, "", `/?token=${"x".repeat(43)}`);
      let finish!: () => void;
      client.publicRequest.mockImplementation(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      );
      render(<WebAccountAccess {...(mode === "forgot-password" ? {} : { mode })} />);
      fireEvent.click(screen.getByText("العربية"));
      if (mode !== "reset-password")
        fireEvent.change(screen.getByLabelText("الإيميل الجامعي"), {
          target: { value: " S12345678@STU.NAJAH.EDU " },
        });
      if (mode !== "forgot-password") {
        fireEvent.change(screen.getByLabelText("كلمة المرور الجديدة"), {
          target: { value: "ExamplePassword123!" },
        });
        fireEvent.change(screen.getByLabelText("تأكيد كلمة المرور"), {
          target: { value: "ExamplePassword123!" },
        });
        fireEvent.click(screen.getByText("إظهار كلمات المرور"));
        expect((screen.getByLabelText("كلمة المرور الجديدة") as HTMLInputElement).type).toBe(
          "text",
        );
        fireEvent.click(screen.getByText("إخفاء كلمات المرور"));
      }
      const form = document.querySelector("form")!;
      fireEvent.submit(form);
      fireEvent.submit(form);
      expect(client.publicRequest).toHaveBeenCalledTimes(1);
      expect(screen.getByText("جارٍ الحفظ…")).toBeTruthy();
      expect(client.publicRequest).toHaveBeenCalledWith(
        "/auth/" + mode,
        mode === "forgot-password"
          ? { email: row.email }
          : mode === "activate"
            ? { email: row.email, token: "x".repeat(43), password: "ExamplePassword123!" }
            : { token: "x".repeat(43), password: "ExamplePassword123!" },
      );
      await act(async () => finish());
      expect(screen.getByRole("status")).toBeTruthy();
      fireEvent.click(screen.getByText("English"));
      expect(screen.getByRole("status").textContent).toContain(
        mode === "forgot-password" ? "If an eligible" : "Saved.",
      );
    },
  );
  it.each(["", "short", "x".repeat(129)])(
    "rejects invalid password/link before network (%#)",
    async (password) => {
      window.history.replaceState(
        {},
        "",
        "/?token=" + (password === "" ? "invalid" : "x".repeat(43)),
      );
      render(<WebAccountAccess mode="reset-password" />);
      fireEvent.change(screen.getByLabelText("New password"), { target: { value: password } });
      fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: password } });
      fireEvent.submit(document.querySelector("form")!);
      expect(screen.getByRole("alert")).toBeTruthy();
      expect(client.publicRequest).not.toHaveBeenCalled();
    },
  );
});

describe("account administration recovery branches", () => {
  it.each([false, true])("renames and re-invites accounts (Arabic=%s)", async (ar) => {
    const { result } = renderHook(() => useAccountAdmin(client as never, ar));
    await waitFor(() => expect(result.current.ready).toBe(true));
    await act(async () => {
      expect(await result.current.rename("student", "New name")).toBe(true);
    });
    expect(client.authorizedRequest).toHaveBeenCalledWith("/accounts/student", "PATCH", {
      fullName: "New name",
    });
    expect(result.current.notice).toContain(ar ? "تم تحديث" : "Name updated");
    await act(async () => {
      expect(await result.current.invite("student")).toBe(true);
    });
    expect(client.authorizedRequest).toHaveBeenCalledWith(
      "/accounts/student/invitation",
      "POST",
      {},
    );
    expect(result.current.notice).toContain(ar ? "دعوة" : "invitation");
    await act(async () => {
      await result.current.create({
        role: "STUDENT",
        fullName: "Created",
        universityNumber: "12345679",
      });
    });
    expect(result.current.notice).toContain(ar ? "تم إنشاء" : "Account created");
  });
  it("shows a read failure, reloads, and prevents overlapping mutations", async () => {
    client.authorizedRequest.mockRejectedValueOnce({ status: 403 });
    const { result } = renderHook(() => useAccountAdmin(client as never));
    await waitFor(() => expect(result.current.error).toContain("department head"));
    await act(async () => {
      await result.current.reload();
    });
    let finish!: (value: unknown) => void;
    client.authorizedRequest.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    let pending!: Promise<boolean>;
    act(() => {
      pending = result.current.invite("student");
    });
    await act(async () => {
      expect(await result.current.rename("student", "Ignored")).toBe(false);
    });
    await act(async () => {
      finish({ ok: true });
      await pending;
    });
    expect(result.current.busy).toBe(false);
  });
  it("ignores stale reloads and responses after unmount", async () => {
    let finish!: (value: unknown) => void;
    client.authorizedRequest.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const { result, unmount } = renderHook(() => useAccountAdmin(client as never));
    await act(async () => {
      await result.current.reload();
    });
    await act(async () => {
      finish([{ ...row, id: "obsolete" }]);
    });
    expect(result.current.accounts[0].id).toBe("student");
    unmount();
  });
});

it.each([0, 400, 401, 403, 409, 429, 500])(
  "provides account administration errors in both languages (%s)",
  async (status) => {
    const { accountAdminMessage } = await import("../../../shared/auth/useAccountAdmin");
    for (const ar of [false, true]) expect(accountAdminMessage({ status }, ar)).toBeTruthy();
    expect(accountAdminMessage(null)).toContain("Could not save");
  },
);
it("checks an existing web account again when the browser regains focus", async () => {
  client.account = row as never;
  client.me.mockResolvedValue(row);
  render(
    <WebSessionBoundary role="student" env={{ VITE_AUTH_MODE: "api" }}>
      <p>Private focus workspace</p>
    </WebSessionBoundary>,
  );
  await screen.findByText("Private focus workspace");
  fireEvent(window, new Event("focus"));
  await waitFor(() => expect(client.me).toHaveBeenCalledTimes(2));
});
it("renders demo boundaries without contacting the API", () => {
  render(
    <WebSessionBoundary role="student" env={{ VITE_AUTH_MODE: "demo" }}>
      <p>Local demo</p>
    </WebSessionBoundary>,
  );
  expect(screen.getByText("Local demo")).toBeTruthy();
  expect(client.restore).not.toHaveBeenCalled();
});
it("logs out from a failed web session and redirects to login", async () => {
  const replace = vi.fn(),
    real = window;
  vi.stubGlobal(
    "window",
    new Proxy(real, {
      get(target, key) {
        if (key === "location") return { replace, origin: "http://localhost", search: "" };
        const value = Reflect.get(target, key, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    }),
  );
  client.restore.mockRejectedValue({ status: 0 });
  client.logout.mockResolvedValue(undefined);
  render(
    <WebSessionBoundary role="student" env={{}}>
      <p>Hidden</p>
    </WebSessionBoundary>,
  );
  await screen.findByRole("alert");
  fireEvent.click(screen.getByText("Log out"));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
  expect(client.logout).toHaveBeenCalledTimes(1);
});
it("redirects rejected sessions and ignores late completion after unmount", async () => {
  const replace = vi.fn(),
    real = window;
  vi.stubGlobal(
    "window",
    new Proxy(real, {
      get(target, key) {
        if (key === "location") return { replace, origin: "http://localhost", search: "" };
        const value = Reflect.get(target, key, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    }),
  );
  client.restore.mockRejectedValueOnce({ status: 401 });
  const first = render(
    <WebSessionBoundary role="student" env={{}}>
      <p>Hidden</p>
    </WebSessionBoundary>,
  );
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
  first.unmount();
  replace.mockClear();
  let finish!: (value: unknown) => void;
  client.restore.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const next = render(
    <WebSessionBoundary role="student" env={{}}>
      <p>Hidden</p>
    </WebSessionBoundary>,
  );
  next.unmount();
  await act(async () => finish(row));
  expect(replace).not.toHaveBeenCalled();
});

it.each(["SUPERVISOR", "WORKSHOP_MANAGER"] as const)(
  "web head creates %s with staff identity",
  async (role) => {
    render(<AccountAdministration onAccounts={() => {}} />);
    await screen.findByText("Test student");
    fireEvent.click(screen.getByText("Add account"));
    fireEvent.change(screen.getByLabelText("Role"), { target: { value: role } });
    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Test staff" } });
    fireEvent.change(screen.getByLabelText("University number"), {
      target: { value: role === "SUPERVISOR" ? "1234" : "12345" },
    });
    fireEvent.change(screen.getByLabelText("University email"), {
      target: { value: "STAFF@najah.edu" },
    });
    fireEvent.click(screen.getByText("Save"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(client.authorizedRequest).toHaveBeenCalledWith(
      "/accounts",
      "POST",
      expect.objectContaining({ role, email: "staff@najah.edu" }),
    );
  },
);
it("web head filters accounts, renames, resends and cancels without exposing status actions", async () => {
  client.authorizedRequest.mockResolvedValue([
    { ...row, status: "PENDING_ACTIVATION" },
    {
      ...row,
      id: "staff",
      role: "SUPERVISOR",
      fullName: "Disabled staff",
      universityNumber: null,
      employeeNumber: "1234",
      status: "DISABLED",
    },
  ]);
  render(<AccountAdministration onAccounts={() => {}} />);
  await screen.findByText("Disabled staff");
  fireEvent.click(screen.getByRole("button", { name: "Supervisor" }));
  expect(screen.queryByText("Test student")).toBeNull();
  fireEvent.click(screen.getByText("All accounts"));
  fireEvent.change(screen.getByLabelText("Search accounts"), { target: { value: "no-match" } });
  expect(screen.getByText("No matching accounts.")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Search accounts"), { target: { value: "" } });
  fireEvent.click(screen.getAllByRole("button", { name: "Edit", exact: true })[0]);
  fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Updated name" } });
  fireEvent.click(screen.getByText("Save"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(client.authorizedRequest).toHaveBeenCalledWith("/accounts/student", "PATCH", {
    fullName: "Updated name",
  });
  fireEvent.click(screen.getByText("Resend invitation"));
  await waitFor(() =>
    expect(client.authorizedRequest).toHaveBeenCalledWith(
      "/accounts/student/invitation",
      "POST",
      {},
    ),
  );
  await waitFor(() =>
    expect((screen.getByText("Add account") as HTMLButtonElement).disabled).toBe(false),
  );
  fireEvent.click(screen.getByText("Add account"));
  fireEvent.click(screen.getByText("Cancel"));
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByText("Refresh accounts"));
});
it("web head preserves a failed creation and reconciles before retry", async () => {
  render(<AccountAdministration onAccounts={() => {}} />);
  await screen.findByText("Test student");
  fireEvent.click(screen.getByText("Add account"));
  fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Uncertain" } });
  fireEvent.change(screen.getByLabelText("University number"), { target: { value: "12345679" } });
  client.authorizedRequest.mockRejectedValueOnce({ status: 0 });
  fireEvent.click(screen.getByText("Save"));
  await screen.findByText("Reload accounts");
  expect((screen.getByLabelText("Full name") as HTMLInputElement).value).toBe("Uncertain");
  fireEvent.click(screen.getByText("Reload accounts"));
  await waitFor(() => expect((screen.getByText("Save") as HTMLButtonElement).disabled).toBe(false));
});
it('keeps previous semester account management read only even for pending accounts',async()=>{
 client.authorizedRequest.mockResolvedValue([{...row,status:'PENDING_ACTIVATION'}]);
 render(<AccountAdministration onAccounts={()=>{}} termId="old" accountIds={['student']} readOnly onRemoveFromTerm={vi.fn()}/>);
 await screen.findByText('Test student');
 expect((screen.getByRole('button',{name:'Add account'}) as HTMLButtonElement).disabled).toBe(true);
 expect((screen.getByRole('button',{name:'Edit',exact:true}) as HTMLButtonElement).disabled).toBe(true);
 expect((screen.getByRole('button',{name:'Resend invitation'}) as HTMLButtonElement).disabled).toBe(true);
 expect((screen.getByRole('button',{name:'Remove from semester'}) as HTMLButtonElement).disabled).toBe(true);
});
it('adds existing accounts to the selected semester with recoverable membership errors',async()=>{
 const add=vi.fn().mockRejectedValueOnce(new Error('Membership failed')).mockRejectedValueOnce({}).mockResolvedValue(undefined);
 render(<AccountAdministration onAccounts={()=>{}} termId="current" accountIds={[]} onAddToTerm={add}/>);
 const select=screen.getByLabelText('Existing account for semester') as HTMLSelectElement;
 await waitFor(()=>expect(select.options.length).toBe(2));
 fireEvent.change(select,{target:{value:'student'}});fireEvent.click(screen.getByRole('button',{name:'Add to semester'}));
 await screen.findByText('Membership failed');fireEvent.click(screen.getByRole('button',{name:'Add to semester'}));
 await screen.findByText('Could not add account to semester.');fireEvent.click(screen.getByRole('button',{name:'Add to semester'}));
 await waitFor(()=>expect(select.value).toBe(''));expect(add).toHaveBeenCalledWith('student');expect(add).toHaveBeenCalledTimes(3);
});
it('removes only semester membership and supports retry after errors',async()=>{
 const remove=vi.fn().mockRejectedValueOnce(new Error('Reassign group first')).mockRejectedValueOnce({}).mockResolvedValue(undefined);
 render(<AccountAdministration onAccounts={()=>{}} termId="current" accountIds={['student']} onRemoveFromTerm={remove}/>);
 await screen.findByText('Test student');fireEvent.click(screen.getByRole('button',{name:'Remove from semester'}));
 await screen.findByText('Reassign group first');fireEvent.click(screen.getByRole('button',{name:'Remove from semester'}));
 await screen.findByText('Could not remove semester membership.');fireEvent.click(screen.getByRole('button',{name:'Remove from semester'}));
 await waitFor(()=>expect(remove).toHaveBeenCalledTimes(3));expect(remove).toHaveBeenCalledWith('student');
 expect(client.authorizedRequest.mock.calls.some(([path,method])=>path==='/accounts/student'&&method==='DELETE')).toBe(false);
});
it('provisions an account into the selected semester and refreshes the semester roster',async()=>{
 const changed=vi.fn();render(<AccountAdministration onAccounts={()=>{}} termId="current-term" onChanged={changed}/>);
 await screen.findByText('Test student');fireEvent.click(screen.getByRole('button',{name:'Add account'}));
 fireEvent.change(screen.getByLabelText('Full name'),{target:{value:'Semester student'}});
 fireEvent.change(screen.getByLabelText('University number'),{target:{value:'12345679'}});
 fireEvent.submit(document.querySelector('form')!);
 await waitFor(()=>expect(changed).toHaveBeenCalled());
 expect(client.authorizedRequest).toHaveBeenCalledWith('/accounts','POST',expect.objectContaining({termId:'current-term',universityNumber:'12345679'}));
});
