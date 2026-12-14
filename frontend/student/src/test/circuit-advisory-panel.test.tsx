import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { CircuitReviewPanel } from "../components/lab/CircuitReviewPanel";
const api = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../../../../shared/auth/web-session", () => ({
  webClient: () => ({ authorizedRequest: api.request }),
}));
const data = { parts: [{ id: "u", type: "arduino-uno", x: 0, z: 0, rot: 0 }], wires: [] };
const finding = {
  id: "fault",
  code: "VOLTAGE",
  severity: "error",
  partIds: ["u"],
  wireIds: [],
  pins: ["u · 5V"],
  evidenceIds: ["uno-vin"],
  title: "جهد غير مناسب",
  reason: "9 V إلى طرف 5V",
  effect: "قد يتضرر الطرف",
  action: "استخدم VIN وفق نطاقه",
  corrections: [
    {
      id: "fix",
      kind: "move-endpoint",
      wireId: "w",
      end: "to",
      partId: "u",
      pin: 24,
      pinName: "VIN",
      verifiedAgainstRule: "fault",
      label: "انقل إلى VIN",
    },
  ],
};
const result = {
  engineVersion: "test",
  graphHash: "h",
  status: "issues_found",
  findings: [finding],
  evidence: [
    {
      id: "uno-vin",
      title: "Arduino pinout",
      url: "https://docs.arduino.cc/resources/pinouts/A000066-full-pinout.pdf",
      section: "VIN",
      scope: "arduino-uno",
      text: "VIN",
    },
  ],
  coverage: { parts: 1, wires: 0, unverifiedModels: [] },
  ai: { status: "not_requested", focusIds: [] },
  scopeNote: "ليس ضمان سلامة",
};
const props = {
  getData: () => data,
  dataKey: "v1",
  models: [],
  readOnly: false,
  onHighlight: vi.fn(),
  onApply: vi.fn(),
};
beforeEach(() => {
  api.request.mockReset();
  props.onApply.mockReset();
  props.onHighlight.mockReset();
  api.request.mockImplementation(async (path) =>
    path.endsWith("/configuration")
      ? { provider: "groq", available: true }
      : structuredClone(result),
  );
});
afterEach(cleanup);
it("submits actual circuit via POST, discloses provider, and never auto-applies a correction", async () => {
  render(<CircuitReviewPanel {...props} />);
  await waitFor(() =>
    expect(
      (screen.getByRole("checkbox", { name: "AI focus consent" }) as HTMLInputElement).disabled,
    ).toBe(false),
  );
  fireEvent.change(screen.getByLabelText("Wiring review language"), { target: { value: "ar" } });
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "ليش هاد الجهد غلط؟" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "AI focus consent" }));
  fireEvent.click(screen.getByText("افحص الدارة واشرح النتيجة"));
  await screen.findByText("جهد غير مناسب");
  expect(api.request).toHaveBeenCalledWith(
    "/circuits/advisory",
    "POST",
    expect.objectContaining({
      data,
      language: "ar",
      allowAi: true,
      provider: "groq",
      question: "ليش هاد الجهد غلط؟",
    }),
  );
  expect(props.onApply).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("انقل إلى VIN"));
  expect(props.onApply).not.toHaveBeenCalled();
  expect(screen.getByRole("region", { name: "Correction preview" })).toBeTruthy();
  fireEvent.click(screen.getByText("تأكيد التصحيح وإعادة التحقق"));
  await waitFor(() => expect(props.onApply).toHaveBeenCalledWith(finding.corrections[0]));
  expect(api.request).toHaveBeenLastCalledWith(
    "/circuits/advisory",
    "POST",
    expect.objectContaining({ allowAi: false, data }),
  );
  expect(screen.getByRole("status").textContent).toContain("تغيرت");
});
it("keeps correction disabled on read-only circuits but permits review and source viewing", async () => {
  render(<CircuitReviewPanel {...props} readOnly />);
  fireEvent.click(screen.getByText("افحص الـcircuit واشرح"));
  await screen.findByText("جهد غير مناسب");
  expect((screen.getByText("انقل إلى VIN") as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByText("حدد مكان الـissue"));
  expect(props.onHighlight).toHaveBeenCalledWith(finding);
  expect(screen.getByRole("link", { name: "Arduino pinout" }).getAttribute("href")).toContain(
    "docs.arduino.cc",
  );
});
it("ignores late results after the graph changes and retains original input on failure", async () => {
  let finish!: (v: unknown) => void;
  api.request.mockImplementation((path) =>
    path.endsWith("/configuration")
      ? Promise.resolve({ provider: "groq", available: true })
      : new Promise((r) => (finish = r)),
  );
  const view = render(<CircuitReviewPanel {...props} />);
  fireEvent.click(screen.getByText("افحص الـcircuit واشرح"));
  view.rerender(<CircuitReviewPanel {...props} dataKey="v2" />);
  finish(result);
  await waitFor(() => expect(screen.queryByText("جارٍ فحص الـcircuit…")).toBeNull());
  expect(screen.queryByText("جهد غير مناسب")).toBeNull();
  api.request.mockRejectedValueOnce({ status: 0 });
  fireEvent.click(screen.getByText("افحص الـcircuit واشرح"));
  await screen.findByRole("alert");
  expect(props.onApply).not.toHaveBeenCalled();
  expect(data.parts[0]!.type).toBe("arduino-uno");
});
it("binds consent to the actual configured provider and uses grounded fallback findings", async () => {
  api.request.mockImplementation(async (path) =>
    path.endsWith("/configuration")
      ? { provider: "gemini", available: true }
      : { ...result, ai: { status: "unavailable", focusIds: [] } },
  );
  render(<CircuitReviewPanel {...props} />);
  await screen.findByText(/لـGemini/);
  fireEvent.click(screen.getByRole("checkbox", { name: "AI focus consent" }));
  fireEvent.click(screen.getByText("افحص الـcircuit واشرح"));
  await screen.findByText("جهد غير مناسب");
  expect(api.request).toHaveBeenCalledWith(
    "/circuits/advisory",
    "POST",
    expect.objectContaining({ provider: "gemini" }),
  );
  expect(screen.getByText(/النتائج المحلية بالأدلة لسه موجودة/)).toBeTruthy();
});

it("refuses a correction when fresh deterministic validation no longer offers it", async () => {
  render(<CircuitReviewPanel {...props} />);
  fireEvent.click(screen.getByText("افحص الـcircuit واشرح"));
  await screen.findByText("جهد غير مناسب");
  fireEvent.click(screen.getByText("انقل إلى VIN"));
  api.request.mockResolvedValueOnce({ ...result, findings: [] });
  fireEvent.click(screen.getByText("تأكيد التصحيح وإعادة التحقق"));
  await screen.findByRole("alert");
  expect(props.onApply).not.toHaveBeenCalled();
});
it("refuses a late correction response after the circuit changes", async () => {
  const view = render(<CircuitReviewPanel {...props} />);
  fireEvent.click(screen.getByText("افحص الـcircuit واشرح"));
  await screen.findByText("جهد غير مناسب");
  fireEvent.click(screen.getByText("انقل إلى VIN"));
  let finish!: (value: unknown) => void;
  api.request.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  fireEvent.click(screen.getByText("تأكيد التصحيح وإعادة التحقق"));
  view.rerender(<CircuitReviewPanel {...props} dataKey="changed" />);
  finish(result);
  await screen.findByRole("alert");
  expect(props.onApply).not.toHaveBeenCalled();
});

it("does not apply a pending correction after edit permission is removed", async () => {
  const view = render(<CircuitReviewPanel {...props} />);
  fireEvent.click(screen.getByText("افحص الـcircuit واشرح"));
  await screen.findByText("جهد غير مناسب");
  fireEvent.click(screen.getByText("انقل إلى VIN"));
  let finish!: (value: unknown) => void;
  api.request.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  fireEvent.click(screen.getByText("تأكيد التصحيح وإعادة التحقق"));
  view.rerender(<CircuitReviewPanel {...props} readOnly />);
  finish(result);
  await screen.findByRole("alert");
  expect(props.onApply).not.toHaveBeenCalled();
});

it("passes the declared component revision into deterministic review", async () => {
  render(<CircuitReviewPanel {...props} componentVariants={{ u: "arduino-uno-official" }} />);
  fireEvent.click(screen.getByText("افحص الـcircuit واشرح"));
  await screen.findByText("جهد غير مناسب");
  expect(api.request).toHaveBeenCalledWith(
    "/circuits/advisory",
    "POST",
    expect.objectContaining({
      analysisConditions: { componentVariants: { u: "arduino-uno-official" } },
    }),
  );
});
