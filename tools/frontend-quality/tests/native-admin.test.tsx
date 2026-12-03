import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AccountAdministration } from "../../../mobile/src/features/department/AccountAdministration";
const state = vi.hoisted(() => ({ language: "en", request: vi.fn() }));
vi.mock("@/features/auth/client", () => ({ authClient: { authorizedRequest: state.request } }));
vi.mock("@/i18n", () => ({ useLanguage: () => ({ language: state.language }) }));
vi.mock("@/components/TouchTarget", () => import("./native-primitives"));
vi.mock("@/theme", () => import("../../../mobile/src/theme/colors"));
vi.mock("lucide-react-native", () => ({ Ellipsis: () => null }));
vi.mock("@/components", () => import("./native-primitives"));
vi.mock("@/components/MobileKit", async () => {
  const { View, TextField } = await import("./native-primitives");
  return {
    kit: { row: {}, list: {} },
    Panel: View,
    SearchField: TextField,
    SelectField: ({label,value,options,onChange}:any)=><label>{label}<select aria-label={label} value={value} onChange={e=>onChange(e.target.value)}>{options.map((o:any)=><option key={o.id} value={o.id}>{o.label}</option>)}</select></label>,
    useCopy: () => (en: string, ar: string) => (state.language === "ar" ? ar : en),
    Chips: ({ options, onChange }: any) => (
      <div>
        {options.map((o: any) => (
          <button key={o.id} onClick={() => onChange(o.id)}>
            {o.label}
          </button>
        ))}
      </div>
    ),
    FormSheet: ({ visible, children, footer, onClose, title }: any) =>
      visible ? (
        <div role="dialog" aria-label={title}>
          {children}
          {footer}
          <button onClick={onClose}>Cancel</button>
        </div>
      ) : null,
  };
});
const row = {
  id: "student",
  role: "STUDENT",
  fullName: "Test student",
  email: "s12345678@stu.najah.edu",
  universityNumber: "12345678",
  status: "PENDING_ACTIVATION",
};
beforeEach(() => {
  state.language = "en";
  state.request.mockReset().mockResolvedValue([row]);
});
afterEach(cleanup);
it.each(["STUDENT", "SUPERVISOR", "WORKSHOP_MANAGER"] as const)(
  "native head creates %s with correct identity fields",
  async (role) => {
    render(<AccountAdministration onAccounts={() => {}} />);
    await screen.findByText("Test student");
    fireEvent.click(screen.getByText("Add account"));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.click(
      dialog.getByText(
        { STUDENT: "Student", SUPERVISOR: "Supervisor", WORKSHOP_MANAGER: "Workshop Manager" }[
          role
        ],
      ),
    );
    fireEvent.change(dialog.getByLabelText("Full name"), { target: { value: "Created account" } });
    fireEvent.change(dialog.getByLabelText("University number"), {
      target: { value: role === "STUDENT" ? "12345679" : role === "SUPERVISOR" ? "1234" : "12345" },
    });
    if (role !== "STUDENT")
      fireEvent.change(dialog.getByLabelText("University email"), {
        target: { value: "STAFF@najah.edu" },
      });
    fireEvent.click(dialog.getByText("Save"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(state.request).toHaveBeenCalledWith(
      "/accounts",
      "POST",
      expect.objectContaining({ role, fullName: "Created account" }),
    );
  },
);
it.each(["en", "ar"])("native head validates names, renames and resends (%s)", async (language) => {
  state.language = language;
  const ar = language === "ar";
  state.request.mockResolvedValue([
    row,
    {
      ...row,
      id: "staff",
      role: "SUPERVISOR",
      universityNumber: null,
      employeeNumber: "1234",
      fullName: "Disabled staff",
      status: "DISABLED",
    },
    { ...row, id: "active", fullName: "Active student", status: "ACTIVE" },
  ]);
  render(<AccountAdministration onAccounts={() => {}} />);
  await screen.findByText("Disabled staff");
  fireEvent.click(screen.getByText(ar ? "إضافة حساب" : "Add account"));
  fireEvent.click(screen.getByText(ar ? "حفظ" : "Save"));
  expect(screen.getByRole("alert")).toBeTruthy();
  fireEvent.click(screen.getByText("Cancel"));
  fireEvent.click(screen.getAllByText(ar ? "تعديل الاسم" : "Edit name")[0]);
  fireEvent.change(screen.getByLabelText(ar ? "الاسم الكامل" : "Full name"), {
    target: { value: "Renamed" },
  });
  fireEvent.click(screen.getByText(ar ? "حفظ" : "Save"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(state.request).toHaveBeenCalledWith("/accounts/student", "PATCH", { fullName: "Renamed" });
  fireEvent.click(screen.getByText(ar ? "إعادة إرسال التفعيل" : "Resend invitation"));
  await waitFor(() =>
    expect(state.request).toHaveBeenCalledWith("/accounts/student/invitation", "POST", {}),
  );
});
it("native head filters and recovers after an uncertain save", async () => {
  render(<AccountAdministration onAccounts={() => {}} />);
  await screen.findByText("Test student");
  fireEvent.click(screen.getByText("Supervisor"));
  expect(screen.getByText("No matching accounts.")).toBeTruthy();
  fireEvent.click(screen.getByText("All"));
  fireEvent.change(screen.getByLabelText("Search accounts"), { target: { value: "missing" } });
  expect(screen.getByText("No matching accounts.")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Search accounts"), { target: { value: "" } });
  fireEvent.click(screen.getByText("Add account"));
  fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Pending save" } });
  state.request.mockRejectedValueOnce({ status: 0 });
  fireEvent.click(screen.getByText("Save"));
  await screen.findByText("Reload accounts");
  expect((screen.getByLabelText("Full name") as HTMLInputElement).value).toBe("Pending save");
  fireEvent.click(screen.getByText("Reload accounts"));
  await waitFor(() => expect((screen.getByText("Save") as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByText("Cancel"));
  fireEvent.click(screen.getByText("Refresh"));
});
it("native account removal requires confirmation and recovers from a linked-record conflict", async () => {
  render(<AccountAdministration onAccounts={() => {}} />);
  await screen.findByText("Test student");
  fireEvent.click(screen.getByText("Delete"));
  fireEvent.click(screen.getByText("Cancel"));
  expect(state.request.mock.calls.filter((c) => c[1] === "DELETE")).toHaveLength(0);
  fireEvent.click(screen.getByText("Delete"));
  state.request.mockRejectedValueOnce({ status: 409 });
  fireEvent.click(screen.getByText("Confirm"));
  await screen.findByText("Reload accounts");
  fireEvent.click(screen.getByText("Reload accounts"));
  await waitFor(() =>
    expect((screen.getByText("Confirm") as HTMLButtonElement).disabled).toBe(false),
  );
  fireEvent.click(screen.getByText("Confirm"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(state.request).toHaveBeenCalledWith("/accounts/student", "DELETE");
});
it.each(['en','ar'])('keeps archived semester accounts readable without exposing edit actions (%s)',async language=>{
 state.language=language;
 render(<AccountAdministration onAccounts={()=>{}} termId="old" accountIds={['student']} readOnly/>);
 await screen.findByText('Test student');
 const ar=language==='ar';expect((screen.getByRole('button',{name:ar?'إضافة حساب':'Add account'}) as HTMLButtonElement).disabled).toBe(true);
 fireEvent.click(screen.getByRole('button',{name:ar?'خيارات Test student':'Actions for Test student'}));
 expect(screen.queryByRole('dialog')).toBeNull();
 expect(screen.getByText(ar?'فصل سابق · للقراءة فقط. الحسابات والسجلات محفوظة.':'Previous semester · Read only. Accounts and history are preserved.')).toBeTruthy();
});
it('adds an existing native account to the selected semester without creating a new account',async()=>{
 const add=vi.fn().mockRejectedValueOnce(new Error('Retry membership')).mockResolvedValue(undefined);
 render(<AccountAdministration onAccounts={()=>{}} termId="current" accountIds={[]} onAddToTerm={add}/>);
 const select=screen.getByLabelText('Existing account') as HTMLSelectElement;await waitFor(()=>expect(select.options.length).toBe(2));
 fireEvent.change(select,{target:{value:'student'}});fireEvent.click(screen.getByRole('button',{name:'Add to semester'}));
 await screen.findByText('Retry membership');fireEvent.click(screen.getByRole('button',{name:'Add to semester'}));
 await waitFor(()=>expect(select.value).toBe(''));expect(add).toHaveBeenCalledWith('student');
 expect(state.request.mock.calls.some(([path,method])=>path==='/accounts'&&method==='POST')).toBe(false);
});
