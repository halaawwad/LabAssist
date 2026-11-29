import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AccountAccessScreen } from "../../../mobile/src/features/auth/AccountAccessScreen";
const state = vi.hoisted(() => ({
  language: "en",
  token: "x".repeat(43),
  request: vi.fn(),
  replace: vi.fn(),
}));
vi.mock("expo-router", () => ({
  useLocalSearchParams: () => ({ token: state.token }),
  router: { replace: state.replace },
}));
vi.mock("@/i18n", () => ({ useLanguage: () => ({ language: state.language }) }));
vi.mock("@/components", () => import("./native-primitives"));
vi.mock("react-native-safe-area-context", () => import("./native-primitives"));
vi.mock("@/components/LabAssistBrand", () => ({ LabAssistBrand: () => null }));
vi.mock("../../../mobile/src/features/auth/client", () => ({
  authClient: { publicRequest: state.request },
  authMessage: () => "Connection failed",
}));
beforeEach(() => {
  state.language = "en";
  state.token = "x".repeat(43);
  state.request.mockReset().mockResolvedValue({ ok: true });
  state.replace.mockClear();
});
afterEach(cleanup);
it.each(["activate", "reset-password", "forgot-password"] as const)(
  "native %s validates, submits once and returns to login",
  async (mode) => {
    let finish!: (value: any) => void;
    state.request.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    render(<AccountAccessScreen mode={mode} />);
    if (mode !== "reset-password")
      fireEvent.change(screen.getByLabelText("University email"), {
        target: { value: "STUDENT@NAJAH.EDU" },
      });
    if (mode !== "forgot-password") {
      fireEvent.change(screen.getByLabelText("New password"), {
        target: { value: "NativePassword123!" },
      });
      fireEvent.change(screen.getByLabelText("Confirm password"), {
        target: { value: "NativePassword123!" },
      });
      fireEvent.click(screen.getByText("Show passwords"));
      expect((screen.getByLabelText("New password") as HTMLInputElement).type).toBe("text");
      fireEvent.click(screen.getByText("Hide passwords"));
    }
    fireEvent.click(screen.getByText(mode === "forgot-password" ? "Send reset link" : "Save"));
    expect(state.request).toHaveBeenCalledTimes(1);
    expect(state.request).toHaveBeenCalledWith(
      "/auth/" + mode,
      mode === "forgot-password"
        ? { email: "student@najah.edu" }
        : mode === "activate"
          ? { email: "student@najah.edu", token: state.token, password: "NativePassword123!" }
          : { token: state.token, password: "NativePassword123!" },
    );
    await act(async () => finish({ ok: true }));
    await screen.findByRole("alert");
    fireEvent.click(screen.getByText("Back to login"));
    expect(state.replace).toHaveBeenCalledWith("/native/login");
  },
);
it.each(["activate", "reset-password", "forgot-password"] as const)(
  "native Arabic %s supports the same payload contract",
  async (mode) => {
    state.language = "ar";
    render(<AccountAccessScreen mode={mode} />);
    if (mode !== "reset-password")
      fireEvent.change(screen.getByLabelText("الإيميل الجامعي"), {
        target: { value: "student@najah.edu" },
      });
    if (mode !== "forgot-password") {
      fireEvent.change(screen.getByLabelText("كلمة المرور الجديدة"), {
        target: { value: "NativePassword123!" },
      });
      fireEvent.change(screen.getByLabelText("تأكيد كلمة المرور"), {
        target: { value: "NativePassword123!" },
      });
      fireEvent.click(screen.getByText("إظهار كلمات المرور"));
      fireEvent.click(screen.getByText("إخفاء كلمات المرور"));
    }
    fireEvent.click(screen.getByText(mode === "forgot-password" ? "إرسال رابط الاستعادة" : "حفظ"));
    await screen.findByRole("alert");
    expect(state.request).toHaveBeenCalledTimes(1);
  },
);
it.each(["en", "ar"])(
  "native invalid email, token, passwords and network retry (%s)",
  async (language) => {
    state.language = language;
    state.token = "invalid";
    render(<AccountAccessScreen mode="activate" />);
    const ar = language === "ar",
      save = () => fireEvent.click(screen.getByText(ar ? "حفظ" : "Save"));
    save();
    expect(state.request).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(ar ? "الإيميل الجامعي" : "University email"), {
      target: { value: "student@najah.edu" },
    });
    save();
    expect(state.request).not.toHaveBeenCalled();
    state.token = "x".repeat(43);
    fireEvent.change(screen.getByLabelText(ar ? "كلمة المرور الجديدة" : "New password"), {
      target: { value: "short" },
    });
    save();
    expect(state.request).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(ar ? "كلمة المرور الجديدة" : "New password"), {
      target: { value: "x".repeat(129) },
    });
    save();
    expect(state.request).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(ar ? "كلمة المرور الجديدة" : "New password"), {
      target: { value: "NativePassword123!" },
    });
    save();
    expect(state.request).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(ar ? "تأكيد كلمة المرور" : "Confirm password"), {
      target: { value: "NativePassword123!" },
    });
    state.request.mockRejectedValueOnce({ status: 0 });
    save();
    await screen.findByText("Connection failed");
    expect(
      (screen.getByLabelText(ar ? "كلمة المرور الجديدة" : "New password") as HTMLInputElement)
        .value,
    ).toBe("NativePassword123!");
    save();
    await waitFor(() => expect(state.request).toHaveBeenCalledTimes(2));
  },
);
it("native back navigation is available before submission", () => {
  render(<AccountAccessScreen mode="forgot-password" />);
  fireEvent.click(screen.getByText("Back to login"));
  expect(state.replace).toHaveBeenCalledWith("/native/login");
});
