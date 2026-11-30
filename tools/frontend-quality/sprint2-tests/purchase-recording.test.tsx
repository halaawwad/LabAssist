import { cleanup, fireEvent, render, screen, waitFor, act } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PurchaseAssistant } from "../../../frontend/student/src/components/PurchaseAssistant";
let recorder: any;
let track: any;
let finance: any;
class Recorder {
  static isTypeSupported = vi.fn(() => true);
  state = "inactive";
  mimeType = "audio/webm";
  ondataavailable: any;
  onstop: any;
  onerror: any;
  constructor(_source: any, options: any) {
    recorder = this;
    this.mimeType = options?.mimeType ?? "audio/webm";
  }
  start() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    this.onstop?.();
  }
}
beforeEach(() => {
  track = { stop: vi.fn() };
  finance = {
    data: { budget: { currency: "ILS" } },
    saving: false,
    assistantRequest: vi.fn().mockResolvedValue({ transcript: "Bought a resistor" }),
    save: vi.fn(),
  };
  vi.stubGlobal("MediaRecorder", Recorder);
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [track] }) },
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const mount = () => render(<PurchaseAssistant finance={finance} onApply={vi.fn()} />);
it("records English audio, transcribes it and releases the microphone", async () => {
  mount();
  fireEvent.change(screen.getByLabelText("Recording language"), { target: { value: "en" } });
  fireEvent.click(screen.getByText("Record purchase"));
  await screen.findByText("Stop recording");
  act(() => recorder.ondataavailable({ data: new Blob(["audio"]) }));
  fireEvent.click(screen.getByText("Stop recording"));
  await waitFor(() =>
    expect(finance.assistantRequest).toHaveBeenCalledWith(
      "transcribe",
      expect.objectContaining({ language: "en", format: "webm" }),
    ),
  );
  await waitFor(() =>
    expect((screen.getByLabelText("Purchase speech text") as HTMLTextAreaElement).value).toBe(
      "Bought a resistor",
    ),
  );
  expect(track.stop).toHaveBeenCalled();
});
it("empty recordings explain the limit without sending audio", async () => {
  mount();
  fireEvent.click(screen.getByText("Record purchase"));
  await screen.findByText("Stop recording");
  fireEvent.click(screen.getByText("Stop recording"));
  expect(screen.getByRole("alert").textContent).toContain("max 4 MiB");
  expect(finance.assistantRequest).not.toHaveBeenCalled();
});
it("permission denial keeps manual entry available", async () => {
  vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValue(Error("denied"));
  mount();
  fireEvent.click(screen.getByText("Record purchase"));
  await screen.findByText(/Microphone unavailable/);
  expect(screen.getByLabelText("Purchase speech text")).not.toBeDisabled();
});
it("recording failure releases tracks and reports an actionable message", async () => {
  mount();
  fireEvent.click(screen.getByText("Record purchase"));
  await screen.findByText("Stop recording");
  act(() => recorder.onerror());
  expect(screen.getByRole("alert").textContent).toContain("Recording failed");
  expect(track.stop).toHaveBeenCalled();
});
it("unmount stops recording and discards the resulting audio", async () => {
  const view = mount();
  fireEvent.click(screen.getByText("Record purchase"));
  await screen.findByText("Stop recording");
  act(() => recorder.ondataavailable({ data: new Blob(["audio"]) }));
  view.unmount();
  expect(track.stop).toHaveBeenCalled();
  expect(finance.assistantRequest).not.toHaveBeenCalled();
});
it("a delayed microphone permission result is released after unmount", async () => {
  let resolve!: (v: any) => void;
  vi.mocked(navigator.mediaDevices.getUserMedia).mockImplementation(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  const view = mount();
  fireEvent.click(screen.getByText("Record purchase"));
  view.unmount();
  await act(async () => resolve({ getTracks: () => [track] }));
  expect(track.stop).toHaveBeenCalled();
});
it("automatically stops a recording at sixty seconds", async () => {
  vi.useFakeTimers();
  mount();
  await act(async () => fireEvent.click(screen.getByText("Record purchase")));
  expect(screen.getByText("Stop recording")).toBeTruthy();
  act(() => vi.advanceTimersByTime(60000));
  expect(screen.getByText("Record purchase")).toBeTruthy();
  expect(track.stop).toHaveBeenCalled();
});
it("unsupported recording APIs explain manual fallback", async () => {
  vi.stubGlobal("MediaRecorder", undefined);
  mount();
  fireEvent.click(screen.getByText("Record purchase"));
  await screen.findByText(/Microphone unavailable/);
});
it("mp4 fallback sends the selected format", async () => {
  Recorder.isTypeSupported.mockImplementation((t) => t === "audio/mp4");
  mount();
  fireEvent.click(screen.getByText("Record purchase"));
  await screen.findByText("Stop recording");
  act(() => recorder.ondataavailable({ data: new Blob(["audio"]) }));
  fireEvent.click(screen.getByText("Stop recording"));
  await waitFor(() =>
    expect(finance.assistantRequest).toHaveBeenCalledWith(
      "transcribe",
      expect.objectContaining({ format: "mp4", language: "ar" }),
    ),
  );
  Recorder.isTypeSupported.mockImplementation(() => true);
});
it("oversized audio never reaches the analysis service", async () => {
  mount();
  fireEvent.click(screen.getByText("Record purchase"));
  await screen.findByText("Stop recording");
  act(() => {
    recorder.ondataavailable({ data: new Blob([]) });
    recorder.ondataavailable({ data: new Blob([new Uint8Array(4194305)]) });
  });
  fireEvent.click(screen.getByText("Stop recording"));
  expect(screen.getByRole("alert").textContent).toContain("max 4 MiB");
  expect(finance.assistantRequest).not.toHaveBeenCalled();
});
it("unsupported MIME selection uses recorder defaults and read errors are actionable", async () => {
  Recorder.isTypeSupported.mockReturnValue(false);
  class FailedReader {
    onerror: any;
    readAsDataURL() {
      this.onerror();
    }
  }
  vi.stubGlobal("FileReader", FailedReader);
  mount();
  fireEvent.click(screen.getByText("Record purchase"));
  await screen.findByText("Stop recording");
  act(() => recorder.ondataavailable({ data: new Blob(["audio"]) }));
  fireEvent.click(screen.getByText("Stop recording"));
  expect(screen.getByRole("alert").textContent).toContain("Could not read recording");
  expect(finance.assistantRequest).not.toHaveBeenCalled();
  Recorder.isTypeSupported.mockReturnValue(true);
});
