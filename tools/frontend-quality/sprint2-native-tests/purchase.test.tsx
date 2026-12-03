import { cleanup, fireEvent, render, screen, waitFor, act } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Platform } from "react-native";
import { PurchaseAssistant } from "../../../mobile/src/native/PurchaseAssistant";
const audio = vi.hoisted(() => ({
  permission: vi.fn(),
  mode: vi.fn(),
  recorder: {
    uri: "recording.m4a",
    prepareToRecordAsync: vi.fn(),
    record: vi.fn(),
    stop: vi.fn(),
    getStatus: vi.fn(),
  },
  fileSize: 10,
  base64: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("expo-audio", () => ({
  useAudioRecorder: () => audio.recorder,
  RecordingPresets: { HIGH_QUALITY: {} },
  requestRecordingPermissionsAsync: audio.permission,
  setAudioModeAsync: audio.mode,
}));
vi.mock("expo-file-system", () => ({
  File: class {
    size = audio.fileSize;
    base64 = audio.base64;
    delete = audio.remove;
  },
}));
vi.mock("@/components", () => ({
  AppText: ({ children, accessibilityRole }: any) => (
    <span role={accessibilityRole}>{children}</span>
  ),
  Button: ({ title, onPress, disabled }: any) => (
    <button disabled={disabled} onClick={onPress}>
      {title}
    </button>
  ),
}));
vi.mock("@/components/MobileKit", () => ({
  kit: {},
  useCopy: () => (en: string) => en,
  Panel: ({ children, title }: any) => (
    <section>
      {title}
      {children}
    </section>
  ),
  Field: ({ label, value, onChangeText, editable }: any) => (
    <input
      aria-label={label}
      value={value}
      disabled={editable === false}
      onChange={(e) => onChangeText(e.target.value)}
    />
  ),
  SegmentedControl: ({ options, value, onChange, accessibilityLabel, disabled }: any) => (
    <select
      disabled={disabled}
      aria-label={accessibilityLabel}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {options.map((o: any) => (
        <option key={o.id} value={o.id}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}));
let finance: any;
const draft = {
  label: "Resistor",
  quantity: 2,
  unitPrice: "3.00",
  total: "6.00",
  currency: "ILS",
  bomItemId: "",
  sellerName: "Shop",
  purchasedOn: "2026-11-30",
  questions: [],
  canApply: true,
};
beforeEach(() => {
  vi.clearAllMocks();
  Platform.OS = "ios";
  audio.permission.mockResolvedValue({ granted: true });
  audio.mode.mockResolvedValue(undefined);
  audio.recorder.prepareToRecordAsync.mockResolvedValue(undefined);
  audio.recorder.stop.mockResolvedValue(undefined);
  audio.recorder.getStatus.mockReturnValue({ isRecording: true });
  audio.recorder.uri = "recording.m4a";
  audio.fileSize = 10;
  audio.base64.mockResolvedValue("audio");
  finance = {
    data: { budget: { currency: "ILS" }, readOnly: false },
    saving: false,
    assistantRequest: vi.fn().mockResolvedValue(draft),
    save: vi.fn().mockResolvedValue(true),
  };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const mount = (apply = vi.fn()) => render(<PurchaseAssistant finance={finance} onApply={apply} />);
const analyse = async () => {
  fireEvent.change(screen.getByLabelText("Purchase speech text"), {
    target: { value: "Bought two resistors for 6 shekels" },
  });
  fireEvent.click(screen.getByText("Analyse purchase"));
  await screen.findByText("Review purchase");
};
it("review can be applied manually or saved directly with one stable retry key", async () => {
  finance.save.mockResolvedValueOnce(false).mockResolvedValue(true);
  const apply = vi.fn();
  mount(apply);
  await analyse();
  fireEvent.click(screen.getByText("Edit details manually"));
  expect(apply).toHaveBeenCalledWith(draft);
  fireEvent.click(screen.getByText("Save purchase"));
  await screen.findByText(/Could not save/);
  expect(screen.getByText("Review purchase")).toBeTruthy();
  fireEvent.click(screen.getByText("Save purchase"));
  await screen.findByText("Purchase recorded.");
  expect(finance.save).toHaveBeenCalledTimes(2);
  expect(finance.save.mock.calls[0][2].requestKey).toBe(finance.save.mock.calls[1][2].requestKey);
  expect(screen.queryByText("Review purchase")).toBeNull();
});
it("thrown save keeps the draft and offers retry", async () => {
  finance.save.mockRejectedValue(Error("offline"));
  mount();
  await analyse();
  fireEvent.click(screen.getByText("Save purchase"));
  await screen.findByText(/Reload and retry/);
  expect(screen.getByText("Review purchase")).toBeTruthy();
});
it("multiple item warnings remain separate and incomplete drafts cannot save", async () => {
  finance.assistantRequest.mockResolvedValue({
    ...draft,
    canApply: false,
    quantity: null,
    unitPrice: null,
    total: null,
    currency: null,
    questions: ["Confirm quantity", "Confirm quantity"],
    lines: [
      { ...draft, label: "A", quantity: null, unitPrice: "2" },
      { ...draft, label: "B", quantity: 1, unitPrice: null },
    ],
  });
  mount();
  await analyse();
  expect(screen.getAllByText("Confirm quantity")).toHaveLength(2);
  expect(screen.getByText("Save purchase")).toBeDisabled();
  expect(screen.queryByText("Edit details manually")).toBeNull();
});
it("records native English audio, transcribes and removes the temporary file", async () => {
  finance.assistantRequest.mockResolvedValue({ transcript: "Bought a resistor" });
  mount();
  fireEvent.change(screen.getByLabelText("Recording language"), { target: { value: "en" } });
  fireEvent.click(screen.getByText("Record purchase"));
  await screen.findByText("Stop recording");
  fireEvent.click(screen.getByText("Stop recording"));
  await waitFor(() =>
    expect(finance.assistantRequest).toHaveBeenCalledWith("transcribe", {
      content: "audio",
      format: "m4a",
      language: "en",
    }),
  );
  expect(audio.remove).toHaveBeenCalled();
  expect(audio.recorder.stop).toHaveBeenCalled();
  await waitFor(() =>
    expect(screen.getByLabelText("Purchase speech text")).toHaveValue("Bought a resistor"),
  );
});
it("permission denial keeps typed purchases available", async () => {
  audio.permission.mockResolvedValue({ granted: false });
  mount();
  fireEvent.click(screen.getByText("Record purchase"));
  await screen.findByText(/Microphone permission/);
  expect(screen.getByLabelText("Purchase speech text")).not.toBeDisabled();
  expect(audio.recorder.record).not.toHaveBeenCalled();
});
it.each(["missing", "oversize", "read"])(
  "recording processing failure %s does not send audio",
  async (kind) => {
    if (kind === "missing") audio.recorder.uri = "";
    if (kind === "oversize") audio.fileSize = 4194305;
    if (kind === "read") audio.base64.mockRejectedValue(Error("read"));
    mount();
    fireEvent.click(screen.getByText("Record purchase"));
    await screen.findByText("Stop recording");
    fireEvent.click(screen.getByText("Stop recording"));
    await screen.findByText(/Could not process recording/);
    expect(finance.assistantRequest).not.toHaveBeenCalled();
  },
);
it("read-only project cannot record or analyse", () => {
  finance.data.readOnly = true;
  mount();
  expect(screen.getByText("Record purchase")).toBeDisabled();
  expect(screen.getByText("Analyse purchase")).toBeDisabled();
});
it("sixty second limit stops recording automatically", async () => {
  finance.assistantRequest.mockResolvedValue({ transcript: "Audio transcript" });
  vi.useFakeTimers();
  mount();
  await act(async () => fireEvent.click(screen.getByText("Record purchase")));
  expect(screen.getByText("Stop recording")).toBeTruthy();
  await act(async () => vi.advanceTimersByTimeAsync(60000));
  expect(audio.recorder.stop).toHaveBeenCalled();
});

it("Expo Web recording reads a blob and releases its object URL", async () => {
  Platform.OS = "web";
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ blob: async () => new Blob(["audio"]) }));
  const revoke = vi.fn();
  vi.stubGlobal("URL", Object.assign(class {}, { revokeObjectURL: revoke }));
  finance.assistantRequest.mockResolvedValue({ transcript: "Web recording" });
  mount();
  fireEvent.click(screen.getByText("Record purchase"));
  await screen.findByText("Stop recording");
  fireEvent.click(screen.getByText("Stop recording"));
  await waitFor(() =>
    expect(finance.assistantRequest).toHaveBeenCalledWith(
      "transcribe",
      expect.objectContaining({ format: "webm" }),
    ),
  );
  expect(revoke).toHaveBeenCalledWith("recording.m4a");
});
it("oversized Expo Web blobs do not reach transcription", async () => {
  Platform.OS = "web";
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({ blob: async () => new Blob([new Uint8Array(4194305)]) }),
  );
  mount();
  fireEvent.click(screen.getByText("Record purchase"));
  await screen.findByText("Stop recording");
  fireEvent.click(screen.getByText("Stop recording"));
  await screen.findByText(/Could not process recording/);
  expect(finance.assistantRequest).not.toHaveBeenCalled();
});
it("Expo Web file-read errors are handled without losing manual entry", async () => {
  Platform.OS = "web";
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ blob: async () => new Blob(["audio"]) }));
  class Reader {
    onerror: any;
    readAsDataURL() {
      this.onerror();
    }
  }
  vi.stubGlobal("FileReader", Reader);
  mount();
  fireEvent.click(screen.getByText("Record purchase"));
  await screen.findByText("Stop recording");
  fireEvent.click(screen.getByText("Stop recording"));
  await screen.findByText(/Could not process recording/);
  expect(screen.getByLabelText("Purchase speech text")).not.toBeDisabled();
});
it("unmount while preparation is pending restores the audio mode", async () => {
  let finish!: () => void;
  audio.recorder.prepareToRecordAsync.mockImplementation(
    () =>
      new Promise<void>((r) => {
        finish = r;
      }),
  );
  const view = mount();
  fireEvent.click(screen.getByText("Record purchase"));
  await waitFor(() => expect(audio.recorder.prepareToRecordAsync).toHaveBeenCalled());
  view.unmount();
  await act(async () => finish());
  expect(audio.recorder.record).not.toHaveBeenCalled();
  expect(audio.mode).toHaveBeenLastCalledWith({ allowsRecording: false });
});

it.each(['audio/mp4', 'audio/ogg'])('Expo Web preserves %s recording format and can record again after service failure', async (mime) => {
  Platform.OS = 'web';
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ blob: async () => new Blob(['audio'], { type: mime }) }));
  vi.stubGlobal('URL', Object.assign(class {}, { revokeObjectURL: vi.fn() }));
  const { ApiError } = await import('../../../shared/auth/session-client');
  finance.assistantRequest.mockRejectedValueOnce(new ApiError(503)).mockResolvedValue({ transcript: 'Bought two resistors' });
  mount();
  for (let attempt = 0; attempt < 2; attempt++) {
    fireEvent.click(screen.getByText('Record purchase'));
    await screen.findByText('Stop recording');
    fireEvent.click(screen.getByText('Stop recording'));
    await waitFor(() => expect(screen.getByText('Record purchase')).toBeEnabled());
  }
  expect(finance.assistantRequest).toHaveBeenLastCalledWith('transcribe', { content: expect.any(String), format: mime.split('/')[1], language: 'ar' });
  await waitFor(() => expect(screen.getByLabelText('Purchase speech text')).toHaveValue('Bought two resistors'));
});
