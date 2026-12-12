import React from "react";
import { Platform } from "@report-native-primitives";
import { render, screen, fireEvent, waitFor, act, cleanup, within } from "@testing-library/react";
import { vi, it, expect, beforeEach, afterEach } from "vitest";
import { PresentationEditor } from "../../../mobile/src/native/reports/PresentationEditor";
import { starterDeck, newSlide } from "../../../mobile/src/domain/presentation/presentations";
const f = vi.hoisted(() => ({
  state: {} as any,
  report: {} as any,
  act: vi.fn(),
  engine: {} as any,
  store: vi.fn(),
  share: vi.fn(),
  request: vi.fn(),
  picker: vi.fn(),
  permission: vi.fn(),
  conflict: null as any,
  history: null as any,
  docPicker: vi.fn(),
  fileWrite: vi.fn(),
  fileBase64: vi.fn(),
  available: vi.fn(),
  nativeShare: vi.fn(),
  finding: null as any,
  stale: false,
  scrollToView: vi.fn(),
  scrollToOffset: vi.fn(),
}));
vi.mock("@/components/ScreenContainer", () => ({
  useScreenScroll: () => ({ scrollToView: f.scrollToView, getScrollOffset: () => 310, scrollToOffset: f.scrollToOffset }),
}));
vi.mock("../../../mobile/src/native/reports/DocumentReviewNative", () => ({
  DocumentReviewNative: ({ locate, onNavigate }: any) => f.finding ? <div><output data-testid="review-location">{locate(f.finding, f.stale) ?? "unavailable"}</output><button onClick={() => onNavigate(f.finding, f.stale)}>Navigate finding</button></div> : null,
}));
vi.mock("@/components", () => ({
  Button: ({ title, onPress, disabled }: any) => (
    <button disabled={disabled} onClick={onPress}>
      {title}
    </button>
  ),
  AppText: ({ children, accessibilityRole }: any) => (
    <span role={accessibilityRole}>{children}</span>
  ),
}));
vi.mock("@/components/MobileKit", () => ({
  useCopy: () => (en: string) => en,
  SheetHeader: ({ title }: any) => <h2>{title}</h2>,
  Panel: ({ children, title }: any) => (
    <section>
      {title && <h3>{title}</h3>}
      {children}
    </section>
  ),
  Field: ({ label, value, onChangeText, editable }: any) => (
    <label>
      {label}
      <input
        aria-label={label}
        value={value}
        disabled={editable === false}
        onChange={(e) => onChangeText(e.target.value)}
      />
    </label>
  ),
  Chips: ({ options, onChange, value }: any) => (
    <div>
      {options.map((o: any) => (
        <button key={o.id} aria-pressed={o.id === value} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  ),
  kit: { wrap: {}, row: {}, grow: {}, stack: {} },
}));
vi.mock("@/components/MobileInput", () => ({
  MobileInput: ({ accessibilityLabel, onChangeText, value, editable }: any) => (
    <input
      aria-label={accessibilityLabel}
      value={value}
      disabled={editable === false}
      onChange={(e) => onChangeText(e.target.value)}
    />
  ),
}));
vi.mock("@/components/TouchTarget", () => ({
  TouchTarget: ({ children, onPress, disabled, accessibilityLabel }: any) => (
    <button aria-label={accessibilityLabel} disabled={disabled} onClick={onPress}>
      {children}
    </button>
  ),
}));
vi.mock("@/components/Disclosure", () => ({
  Disclosure: ({ title, children }: any) => <section aria-label={title}>{children}</section>,
}));
vi.mock("@/components/MobileModal", () => ({
  MobileModal: ({ visible, children }: any) =>
    visible ? <div role="dialog">{children}</div> : null,
}));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: any) => <div>{children}</div>,
}));
vi.mock("@report-native-primitives", async (original) => ({
  ...(await original<any>()),
  Text: ({ children }: any) => <span>{children}</span>,
  Platform: { OS: "web" },
  ImageBackground: ({ children }: any) => <article>{children}</article>,
}));
vi.mock("lucide-react-native", () =>
  Object.fromEntries(
    [
      "ArrowDown",
      "ArrowUp",
      "CheckCircle2",
      "ChevronRight",
      "Eye",
      "FileText",
      "ImagePlus",
      "List",
      "Plus",
      "Table2",
      "Trash2",
      "Type",
      "X",
    ].map((name) => [name, () => null]),
  ),
);
vi.mock("expo-file-system", () => ({
  File: class {
    uri = "file:export.pptx";
    write = (...a: any[]) => f.fileWrite(...a);
    base64 = () => f.fileBase64();
  },
  Paths: { cache: "cache" },
}));
vi.mock("expo-sharing", () => ({
  isAvailableAsync: () => f.available(),
  shareAsync: (...a: any[]) => f.nativeShare(...a),
}));
vi.mock("expo-image-picker", () => ({
  requestMediaLibraryPermissionsAsync: () => f.permission(),
  launchImageLibraryAsync: () => f.picker(),
}));
vi.mock("@/features/shared/reportLabels", () => ({ useStatusLabel: () => (s: string) => s }));
vi.mock("../../../mobile/src/native/reports/liveProjectReports", () => ({
  useLiveReportHistory: () => f.history,
  useReportEditorWorkspace: () => ({
    state: f.state,
    act: f.act,
    draftConflict: () => f.conflict,
    resolveDraftConflict: vi.fn(),
  }),
}));
vi.mock("@/features/auth/client", () => ({
  authClient: { authorizedRequest: (...a: any[]) => f.request(...a) },
}));
vi.mock("../../../mobile/src/native/reports/PdfEngine", () => ({
  default: (props: any) => {
    f.engine = props;
    return null;
  },
}));
vi.mock("../../../mobile/src/native/reports/PdfDocument", () => ({
  default: ({ uri }: any) => <div>PDF {uri}</div>,
}));
vi.mock("../../../mobile/src/native/reports/pdfFiles", () => ({
  storePDF: (...a: any[]) => f.store(...a),
  sharePDF: (...a: any[]) => f.share(...a),
}));
vi.mock("../../../mobile/src/native/reports/ReportCoverPreview", () => ({
  ReportCoverPreview: () => null,
}));
vi.mock("../../../mobile/src/native/reports/ReportImportNative", () => ({
  ReportImportNative: () => null,
}));
vi.mock("../../../mobile/src/native/reports/SourceReportPanelNative", () => ({
  SourceReportPanelNative: () => null,
}));
vi.mock("../../../mobile/src/native/reports/ReportConflictNative", () => ({
  ReportConflictNative: () => null,
}));

vi.mock("../../../mobile/src/native/reports/DeckEngine", () => ({
  default: (props: any) => {
    f.engine = props;
    return null;
  },
}));
vi.mock("../../../mobile/src/native/reports/SlideReorderStrip", () => ({
  SlideReorderStrip: ({ slides, onSelect, onMove }: any) => (
    <section>
      {slides.map((s: any, i: number) => (
        <button key={s.id} onClick={() => onSelect(i)}>
          Select slide {i + 1}
        </button>
      ))}
      <button onClick={() => onMove(9, 3)}>Move tenth to fourth</button>
    </section>
  ),
}));
const click = (name: string | RegExp) =>
  fireEvent.click(screen.getAllByRole("button", { name, exact: typeof name === "string" })[0]);
const show = (supervisor = false) =>
  render(<PresentationEditor report={f.report} supervisor={supervisor} onClose={vi.fn()} />);
beforeEach(() => {
  f.finding = null;
  f.stale = false;
  f.scrollToView.mockReset();
  f.scrollToOffset.mockReset();
  (Platform as any).OS = "web";
  f.available.mockReset().mockResolvedValue(true);
  f.nativeShare.mockReset().mockResolvedValue(undefined);
  f.fileWrite.mockReset();
  f.fileBase64.mockReset().mockResolvedValue("UEs=");
  f.history = null;
  f.act.mockReset().mockResolvedValue(true);
  f.docPicker.mockReset().mockResolvedValue({ canceled: true });
  f.request
    .mockReset()
    .mockImplementation(async (path: string) =>
      path.includes("/permission/") ? { allowed: false } : [],
    );
  f.picker.mockReset().mockResolvedValue({
    canceled: false,
    assets: [{ base64: "aA==", mimeType: "image/png", fileSize: 20 }],
  });
  f.state = {
    users: [
      { id: "n", name: "Noor Owaissi", universityNumber: "12217844" },
      { id: "h", name: "Hala Awwad", universityNumber: "12217669" },
      { id: "s", name: "Ashraf" },
    ],
    projects: [
      {
        id: "p",
        title: "CropBot",
        studentIds: ["n", "h"],
        supervisorIds: ["s"],
        presentationOpen: true,
      },
    ],
    tasks: [],
    reports: [],
  };
  f.report = {
    id: "p:presentation",
    projectId: "p",
    kind: "presentation",
    status: "draft",
    fields: {},
    feedback: [],
    openedBy: [],
    versions: [],
    deck: {
      ...starterDeck("CropBot"),
      imported: { package: "UEs=", name: "original.pptx", width: 960, height: 540, warnings: [] },
      slides: Array.from({ length: 10 }, (_, i) => ({
        ...newSlide("bullets"),
        id: "s" + i,
        title: "Slide " + (i + 1),
        body: "Original content " + i,
        notes: "Notes " + i,
        objects: [
          {
            id: "o" + i,
            kind: "text",
            text: "Measured result " + i,
            x: 100,
            y: 100,
            w: 200,
            h: 60,
            size: 20,
            font: "Arial",
          },
        ],
      })),
    },
  };
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
it("navigates to a reviewed slide and restores the review scroll position", async () => {
  f.finding = { slideNumber: 2, sectionTitle: "Slide 2", quote: "Measured result 1" };
  show();
  expect(screen.getByTestId("review-location").textContent).toBe("Slide 2 · Slide 2");
  click("Navigate finding");
  await waitFor(() => expect(f.scrollToView).toHaveBeenCalled());
  expect(screen.getByText("Measured result 1")).toBeTruthy();
  click("Back to AI Review");
  expect(f.scrollToOffset).toHaveBeenCalledWith(310);
});
it("does not navigate to a stale slide", () => {
  f.finding = { slideNumber: 2, sectionTitle: "Slide 2", quote: "Measured result 1" };
  f.stale = true;
  show();
  expect(screen.getByTestId("review-location").textContent).toBe("unavailable");
  click("Navigate finding");
  expect(screen.getByText("Measured result 0")).toBeTruthy();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
it("reorders tenth to fourth without losing the selected slide or original layout and saves only explicitly", async () => {
  show();
  click("Select slide 10");
  click("Move tenth to fourth");
  expect(f.act).not.toHaveBeenCalled();
  click("Save Draft");
  await waitFor(() => expect(f.act).toHaveBeenCalled());
  const action = f.act.mock.calls[0][0];
  expect(action.autosave).toBe(false);
  expect(action.deck.slides.map((s: any) => s.id)).toEqual([
    "s0",
    "s1",
    "s2",
    "s9",
    "s3",
    "s4",
    "s5",
    "s6",
    "s7",
    "s8",
  ]);
  expect(action.deck.slides[3]).toEqual(f.report.deck.slides[9]);
});
it("edits all content fields and saves typed values", async () => {
  show();
  click("Content");
  for (const [label, value] of [
    ["Slide title", "Testing"],
    ["Kicker", "BENCH"],
    ["Slide body", "Measured 5V"],
    ["Caption", "Circuit"],
    ["Speaker notes", "Explain tolerance"],
  ])
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  click("Save Draft");
  await waitFor(() => expect(f.act).toHaveBeenCalled());
  expect(f.act.mock.calls[0][0].deck.slides[0]).toMatchObject({
    title: "Testing",
    body: "Measured 5V",
    notes: "Explain tolerance",
  });
});
it("adds, duplicates, moves and deletes slides without modifying saved history automatically", () => {
  show();
  click("Add slide");
  expect(screen.getByText(/11 slides/)).toBeTruthy();
  click("Duplicate");
  expect(screen.getByText(/12 slides/)).toBeTruthy();
  click("Move up");
  click("Move down");
  click("Delete slide");
  expect(screen.getByText(/11 slides/)).toBeTruthy();
  expect(f.act).not.toHaveBeenCalled();
});
it("changes built-in design and accent while preserving writing", async () => {
  show();
  click("Design");
  fireEvent.change(screen.getByLabelText("Custom accent color"), { target: { value: "bad" } });
  fireEvent.change(screen.getByLabelText("Custom accent color"), { target: { value: "#336699" } });
  click(/Quiet Margin/);
  click("Save Draft");
  await waitFor(() => expect(f.act).toHaveBeenCalled());
  expect(f.act.mock.calls[0][0].deck.slides[0].title).toBe("Slide 1");
});
it("exports with a working save rather than adding a saved draft bookmark", async () => {
  show();
  click("Export PDF");
  await waitFor(() => expect(f.engine.request?.operation).toBe("pdf"));
  expect(f.act.mock.calls[0][0].autosave).toBe(true);
  await act(async () =>
    f.engine.onResult({
      type: "result",
      id: f.engine.request.id,
      data: "data:application/pdf;base64,cGRm",
      extension: "pdf",
    }),
  );
  expect(screen.getByText("Presentation exported.")).toBeTruthy();
});
it("keeps editing after an engine failure and after a failed working save", async () => {
  f.act.mockResolvedValueOnce(false);
  show();
  click("Export PowerPoint");
  await waitFor(() => expect(f.act).toHaveBeenCalled());
  expect(f.engine.request).toBeNull();
  click("Export PowerPoint");
  await waitFor(() => expect(f.engine.request).toBeTruthy());
  await act(async () =>
    f.engine.onResult({ type: "error", id: f.engine.request.id, message: "Export failed safely" }),
  );
  expect(screen.getByText("Export failed safely")).toBeTruthy();
});
it("uses explicit sharing and revocation without changing the deck", async () => {
  show();
  await waitFor(() =>
    expect(
      (screen.getByRole("button", { name: /Allow reuse/ }) as HTMLButtonElement).disabled,
    ).toBe(false),
  );
  click(/Allow reuse/);
  await screen.findByRole("button", { name: "Stop sharing design" });
  expect(f.request).toHaveBeenCalledWith("/report-templates/presentations/permission/p", "PATCH", {
    allowed: true,
  });
  click("Stop sharing design");
  await waitFor(() =>
    expect(
      f.request.mock.calls
        .filter(
          ([path, method]) =>
            path === "/report-templates/presentations/permission/p" && method === "PATCH",
        )
        .at(-1),
    ).toEqual(["/report-templates/presentations/permission/p", "PATCH", { allowed: false }]),
  );
  expect(await screen.findByRole("button", { name: /Allow reuse/ })).toBeTruthy();
  expect(f.act).not.toHaveBeenCalled();
});
it("does not allow supervisor editing or explicit draft creation", () => {
  show(true);
  expect(screen.queryByRole("button", { name: "Save Draft" })).toBeNull();
  click("Content");
  expect((screen.getByLabelText("Slide title") as HTMLInputElement).disabled).toBe(true);
  click("Present");
  expect(f.act).not.toHaveBeenCalled();
});
it("renders slide advice without generating report AI or saving content", () => {
  show();
  click("Tips");
  expect(screen.queryByRole("button", { name: /Review.*AI/ })).toBeNull();
  expect(f.act).not.toHaveBeenCalled();
});

vi.mock("expo-document-picker", () => ({ getDocumentAsync: () => f.docPicker() }));
it("treats an archived presentation as immutable even if an old open flag remains true", () => {
  f.state.projects[0].readOnly = true;
  show();
  expect(screen.queryByRole("button", { name: "Save Draft" })).toBeNull();
  click("Content");
  expect((screen.getByLabelText("Slide title") as HTMLInputElement).disabled).toBe(true);
});
it("edits text geometry/font/color and layers without changing the source slide design", async () => {
  show();
  click("Object");
  click("text · Measured result 0");
  fireEvent.change(screen.getByLabelText("Object text"), { target: { value: "Calibrated 5V" } });
  for (const [label, value] of [
    ["x", "50"],
    ["y", "60"],
    ["w", "250"],
    ["h", "80"],
    ["size", "24"],
    ["rotation", "15"],
  ])
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fireEvent.change(screen.getByLabelText("w"), { target: { value: "-1" } });
  fireEvent.change(screen.getByLabelText("x"), { target: { value: "bad" } });
  click("Georgia");
  fireEvent.change(screen.getByLabelText("Text color (#RRGGBB)"), { target: { value: "invalid" } });
  fireEvent.change(screen.getByLabelText("Text color (#RRGGBB)"), { target: { value: "#336699" } });
  click("Bold");
  click("Bold ✓");
  click("center");
  click("left");
  click("right");
  click("Bring forward");
  click("Send backward");
  click("Save Draft");
  await waitFor(() => expect(f.act).toHaveBeenCalled());
  expect(f.act.mock.calls[0][0].deck.slides[0].objects[0]).toMatchObject({
    text: "Calibrated 5V",
    x: 50,
    y: 60,
    w: 250,
    h: 80,
    size: 24,
    rotation: 15,
    font: "Georgia",
    color: "#336699",
    align: "right",
  });
});
it("adds text/shapes and images, supports image fit, and removes selected custom objects", async () => {
  show();
  click("Content");
  click("Add text");
  click("Object");
  fireEvent.change(screen.getByLabelText("Object text"), { target: { value: "Observation" } });
  click("Remove object");
  click("Content");
  click("Add shape");
  click("Object");
  fireEvent.change(screen.getByLabelText("Fill color (#RRGGBB)"), { target: { value: "#aabbcc" } });
  click("Remove object");
  click("Content");
  click("Add image");
  await waitFor(() => expect(f.picker).toHaveBeenCalled());
  click("Object");
  click("Fill frame");
  click("Fit image");
  click("Save Draft");
  await waitFor(() => expect(f.act).toHaveBeenCalled());
  expect(
    f.act.mock.calls[0][0].deck.slides[0].objects.some(
      (o: any) => o.kind === "image" && o.fit === "contain",
    ),
  ).toBe(true);
});
it.each(["cancel", "large", "missing", "failed"])(
  "handles image selection %s without overwriting content",
  async (mode) => {
    if (mode === "cancel") f.picker.mockResolvedValue({ canceled: true });
    if (mode === "large")
      f.picker.mockResolvedValue({ canceled: false, assets: [{ fileSize: 6 * 1024 * 1024 }] });
    if (mode === "missing")
      f.picker.mockResolvedValue({ canceled: false, assets: [{ fileSize: 20 }] });
    if (mode === "failed") f.picker.mockRejectedValue(Error("offline"));
    show();
    click("Content");
    click("Add image");
    await waitFor(() => expect(f.picker).toHaveBeenCalled());
    expect(f.act).not.toHaveBeenCalled();
  },
);
it("preserves a saved built-in deck without requesting a nonexistent original and supports theme selection", async () => {
  delete f.report.deck.imported;
  show();
  await waitFor(() => expect(f.request).toHaveBeenCalled());
  expect(f.request.mock.calls.some((c: any[]) => c[0].includes("/report-sources/"))).toBe(false);
  click("Design");
  click(/Quiet Margin/);
  click("Content");
  fireEvent.change(screen.getByLabelText("Slide title"), { target: { value: "My design" } });
  click("Slides");
  click("Add slide");
  click("Save Draft");
  await waitFor(() => expect(f.act).toHaveBeenCalled());
  expect(f.act.mock.calls[0][0].deck.slides).toHaveLength(11);
});
it("previews the whole deck and submits only after confirmation, without bookmarking the preparation save", async () => {
  show();
  click("Present");
  const modal = screen.getByRole("dialog");
  fireEvent.click(within(modal).getByRole("button", { name: "Next", exact: true }));
  fireEvent.click(within(modal).getByRole("button", { name: "Previous", exact: true }));
  click("Close presentation");
  click("Submit presentation");
  await screen.findByText("Submit shared presentation?");
  expect(f.act.mock.calls[0][0].autosave).toBe(true);
  click("Keep editing");
  click("Submit presentation");
  await screen.findByText("Submit shared presentation?");
  click("Confirm submission");
  await screen.findByText("Presentation submitted.");
  expect(f.act).toHaveBeenLastCalledWith({ type: "report.submit", id: "p:presentation" });
});
it("sends supervisor feedback scoped to the chosen submitted slide and preserves failed comments", async () => {
  f.report.history = [{ id: "submitted-v1" }];
  f.report.feedback = [{ id: "old", section: "Slide 1", body: "Earlier note" }];
  show(true);
  expect(screen.getByText(/Earlier note/)).toBeTruthy();
  expect(
    (screen.getByRole("button", { name: "Send feedback" }) as HTMLButtonElement).disabled,
  ).toBe(true);
  fireEvent.change(screen.getByLabelText("Slide feedback"), {
    target: { value: "Clarify measurement" },
  });
  f.act.mockResolvedValueOnce(false);
  click("Send feedback");
  await waitFor(() => expect(f.act).toHaveBeenCalled());
  expect((screen.getByLabelText("Slide feedback") as HTMLInputElement).value).toBe(
    "Clarify measurement",
  );
  click("Send feedback");
  await waitFor(() =>
    expect((screen.getByLabelText("Slide feedback") as HTMLInputElement).value).toBe(""),
  );
  expect(f.act.mock.calls[0][0]).toMatchObject({
    type: "report.review",
    submissionId: "submitted-v1",
    section: "Slide 1",
    body: "Clarify measurement",
  });
});
it("handles cancelled and oversized PowerPoint selection without invoking the deck engine", async () => {
  show();
  click("Import PowerPoint");
  await waitFor(() => expect(f.docPicker).toHaveBeenCalled());
  expect(f.engine.request).toBeNull();
  f.docPicker.mockResolvedValueOnce({
    canceled: false,
    assets: [{ name: "too-big.pptx", size: 100000001 }],
  });
  click("Import PowerPoint");
  await screen.findByText("Choose a PowerPoint file under 100 MB.");
  expect(f.engine.request).toBeNull();
});
it("imports a chosen PowerPoint through the deck engine and keeps its source design", async () => {
  f.docPicker.mockResolvedValue({
    canceled: false,
    assets: [{ name: "New.pptx", size: 200, uri: "file:test" }],
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ arrayBuffer: async () => new Uint8Array([80, 75, 1, 2]).buffer })),
  );
  show();
  click("Import PowerPoint");
  await waitFor(() => expect(f.engine.request?.operation).toBe("import"));
  const next = {
    ...f.report.deck,
    slides: f.report.deck.slides.map((s: any, i: number) =>
      i ? s : { ...s, objects: [{ ...s.objects[0], text: "Imported object" }] },
    ),
  };
  await act(async () => f.engine.onResult({ type: "result", id: f.engine.request.id, deck: next }));
  expect(screen.getByText("Imported object")).toBeTruthy();
  expect(f.act).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
it("reports unreadable import without altering the saved deck", async () => {
  f.docPicker.mockRejectedValue(Error("file inaccessible"));
  show();
  click("Import PowerPoint");
  await screen.findByText("Could not read this PowerPoint.");
  expect(f.act).not.toHaveBeenCalled();
});
it("applies a shared design through the engine while retaining current project writing", async () => {
  f.request.mockImplementation(async (path: string) =>
    path.includes("/permission/")
      ? { allowed: false }
      : path.endsWith("/shared")
        ? { base64: "UEs=", fileName: "Shared.pptx" }
        : [{ id: "shared", name: "ShopMate", slides: 10 }],
  );
  show();
  click("Design");
  await screen.findByRole("button", { name: "ShopMate · 10" });
  click("ShopMate · 10");
  await waitFor(() => expect(f.engine.request?.operation).toBe("import"));
  await act(async () =>
    f.engine.onResult({
      type: "result",
      id: f.engine.request.id,
      deck: { ...f.report.deck, imported: { ...f.report.deck.imported, template: true } },
    }),
  );
  click("Save Draft");
  await waitFor(() => expect(f.act).toHaveBeenCalled());
  expect(JSON.stringify(f.act.mock.calls[0][0].deck)).toContain("Measured result 0");
});
it("handles unavailable shared designs without losing local slides", async () => {
  f.request.mockImplementation(async (path: string) =>
    path.includes("/permission/")
      ? { allowed: false }
      : path.endsWith("/shared")
        ? Promise.reject(Error("offline"))
        : [{ id: "shared", name: "ShopMate", slides: 10 }],
  );
  show();
  click("Design");
  await screen.findByRole("button", { name: "ShopMate · 10" });
  click("ShopMate · 10");
  await screen.findByText("Could not load template. / تعذر تحميل القالب.");
  expect(f.act).not.toHaveBeenCalled();
});
it("loads an archived original through the engine without enabling save", async () => {
  f.state.projects[0].readOnly = true;
  delete f.report.deck;
  f.request.mockImplementation(async (path: string) =>
    path.includes("/report-sources/")
      ? { base64: "UEs=", name: "Archive.pptx" }
      : path.includes("/permission/")
        ? { allowed: false }
        : [],
  );
  show();
  await waitFor(() => expect(f.engine.request?.operation).toBe("import"));
  await act(async () =>
    f.engine.onResult({
      type: "result",
      id: f.engine.request.id,
      deck: {
        ...starterDeck("Archive"),
        imported: { package: "UEs=", name: "Archive.pptx", width: 960, height: 540, warnings: [] },
      },
    }),
  );
  expect(screen.queryByRole("button", { name: "Save Draft" })).toBeNull();
  expect(f.act).not.toHaveBeenCalled();
});

it("keeps processing when an unrelated engine reply arrives, then displays its actual failure", async () => {
  show();
  click("Export PowerPoint");
  await waitFor(() => expect(f.engine.request?.operation).toBe("pptx"));
  const id = f.engine.request.id;
  await act(async () => f.engine.onResult({ type: "ready" }));
  expect(f.engine.request.id).toBe(id);
  await act(async () =>
    f.engine.onResult({ type: "error", id: "unrelated", message: "Wrong request" }),
  );
  expect(screen.queryByText("Wrong request")).toBeNull();
  await act(async () => f.engine.onResult({ type: "error", id, message: "Conversion failed" }));
  expect(screen.getByText("Conversion failed")).toBeTruthy();
  expect(f.engine.request).toBeNull();
});
it("rejects invalid slide geometry before saving or exporting", async () => {
  f.report.deck.slides[0].objects[0].w = -1;
  show();
  click("Save Draft");
  await screen.findByText("Check slide content and object dimensions before saving.");
  click("Export PowerPoint");
  expect(f.act).not.toHaveBeenCalled();
  expect(f.engine.request).toBeNull();
});
it("retains a usable editor when loading the archived original fails", async () => {
  f.state.projects[0].readOnly = true;
  delete f.report.deck;
  f.request.mockImplementation(async (path: string) =>
    path.includes("/report-sources/") ? Promise.reject(Error("offline")) : [],
  );
  show();
  await screen.findByText("Could not load the original presentation. Reload and retry.");
  expect(screen.queryByRole("button", { name: "Save Draft" })).toBeNull();
});
it("reports sharing permission failure without claiming a shared design", async () => {
  f.request.mockImplementation(async (path: string, options: any) =>
    options === "PATCH"
      ? Promise.reject(Error("offline"))
      : path.includes("/permission/")
        ? { allowed: false }
        : [],
  );
  show();
  await waitFor(() =>
    expect(
      (screen.getByRole("button", { name: /Allow reuse/ }) as HTMLButtonElement).disabled,
    ).toBe(false),
  );
  click(/Allow reuse/);
  await screen.findByText("Could not save sharing permission. / تعذر حفظ الموافقة.");
  expect(screen.queryByRole("button", { name: "Stop sharing design" })).toBeNull();
});

it.each(["available", "unavailable", "write-failure"])(
  "exports PowerPoint through native device sharing: %s",
  async (mode) => {
    (Platform as any).OS = "ios";
    if (mode === "unavailable") f.available.mockResolvedValue(false);
    if (mode === "write-failure")
      f.fileWrite.mockImplementation(() => {
        throw Error("Device storage full");
      });
    show();
    click("Export PowerPoint");
    await waitFor(() => expect(f.engine.request?.operation).toBe("pptx"));
    await act(async () =>
      f.engine.onResult({
        type: "result",
        id: f.engine.request.id,
        data: "data:application/vnd.openxmlformats-officedocument.presentationml.presentation;base64,UEs=",
      }),
    );
    expect(f.fileWrite).toHaveBeenCalledWith(new Uint8Array([80, 75]));
    if (mode === "available") expect(f.nativeShare).toHaveBeenCalledWith("file:export.pptx");
    else {
      expect(f.nativeShare).not.toHaveBeenCalled();
      expect(
        screen.getByText(
          mode === "unavailable" ? "Sharing is unavailable on this device." : "Device storage full",
        ),
      ).toBeTruthy();
    }
  },
);
it("reads a selected device PowerPoint through its local file API", async () => {
  (Platform as any).OS = "ios";
  f.docPicker.mockResolvedValue({
    canceled: false,
    assets: [{ name: "Device.pptx", uri: "file:device.pptx", size: 200 }],
  });
  show();
  click("Import PowerPoint");
  await waitFor(() => expect(f.engine.request?.base64).toBe("UEs="));
  expect(f.fileBase64).toHaveBeenCalledOnce();
});
it("navigates slides both ways and changes a blank slide layout without writing automatically", async () => {
  delete f.report.deck.imported;
  show();
  click("Next");
  expect(screen.getByText("2 / 10")).toBeTruthy();
  click("Previous");
  click("Key points");
  click("Save Draft");
  await waitFor(() => expect(f.act).toHaveBeenCalled());
  expect(f.act.mock.calls[0][0].deck.slides[0].layout).toBe("bullets");
});

it.each([true, false])(
  "starts an empty idea only after confirmation and successful workspace replacement: %s",
  async (ok) => {
    f.history = { restore: vi.fn() };
    f.act.mockResolvedValue(ok);
    show();
    click(/^Start new ·/);
    click(/^Start new without/);
    await waitFor(() => expect(f.act).toHaveBeenCalled());
    const action = f.act.mock.calls[0][0];
    expect(action.startNew).toBe(true);
    expect(action.autosave).toBeUndefined();
    expect(action.deck.slides).toHaveLength(1);
    expect(action.deck.title).toBe("CropBot");
    if (!ok)
      expect(
        screen.getByText("Could not complete the draft action. Your saved work is preserved."),
      ).toBeTruthy();
  },
);
