import React from "react";
import { render, screen, fireEvent, waitFor, cleanup, within, act } from "@testing-library/react";
import { vi, it, expect, beforeEach, afterEach } from "vitest";
import { PresentationEditor } from "../../../frontend/student/src/components/PresentationEditor";
import { newSlide, starterDeck } from "../../../frontend/student/src/lib/presentations";
const f = vi.hoisted(() => ({
  deck: null as any,
  load: vi.fn(),
  save: vi.fn(),
  request: vi.fn(),
  exportPdf: vi.fn(),
  exportPptx: vi.fn(),
  linked: false,
  writable: true,
  store: {} as any,
  importer: vi.fn(),
  archived: false,
  feedback: [] as any[],
  reviewFinding: {} as any,
  reviewStale: false,
}));
vi.mock("../../../frontend/student/src/components/DocumentReviewPanel", () => ({
  DocumentReviewPanel: ({ locate, onNavigate }: any) => <div><output data-testid="review-location">{locate(f.reviewFinding, f.reviewStale) ?? "unavailable"}</output><button onClick={() => onNavigate(f.reviewFinding, f.reviewStale)}>Navigate finding</button></div>,
}));
vi.mock("@/lib/projectWorkspace", () => ({ project: { name: "CropBot" } }));
vi.mock("@/lib/presentationScene", async (importOriginal) => ({
  ...(await importOriginal<any>()),
  loadPresentation: () => f.load(),
  storePresentation: (...args: any[]) => f.save(...args),
}));
vi.mock("@/lib/linkedPresentation", () => ({
  linkedPresentation: () => f.linked,
  presentationWritable: () => f.writable,
  presentationArchived: () => f.archived,
  presentationFeedback: () => f.feedback,
  presentationStore: async () => ({ project: { id: "p", readOnly: f.archived }, store: f.store }),
}));
vi.mock("../../../shared/auth/web-session", () => ({
  webClient: () => ({ authorizedRequest: f.request }),
}));
vi.mock("@/lib/presentationExport", () => ({
  exportDeckPdf: (...a: any[]) => f.exportPdf(...a),
  exportDeckPptx: (...a: any[]) => f.exportPptx(...a),
}));
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: any) => (open ? <div role="dialog">{children}</div> : null),
  DialogContent: ({ children }: any) => <div>{children}</div>,
  DialogHeader: ({ children }: any) => <header>{children}</header>,
  DialogTitle: ({ children }: any) => <h2>{children}</h2>,
  DialogDescription: ({ children }: any) => <p>{children}</p>,
}));
vi.mock("../../../shared/reports/ReportImportPanel", () => ({ ReportImportPanel: () => null }));
beforeEach(() => {
  localStorage.clear();
  f.linked = false;
  f.reviewStale = false;
  f.reviewFinding = { slideNumber: 2, sectionTitle: "Topic 2", quote: "Original design 1" };
  f.archived = false;
  f.feedback = [];
  f.importer.mockReset().mockImplementation(async () => ({
    ...f.deck,
    imported: {
      package: "UEs=",
      name: "Original.pptx",
      width: 960,
      height: 540,
      warnings: ["Chart preview simplified"],
    },
  }));
  f.writable = true;
  f.deck = {
    ...starterDeck("CropBot"),
    slides: Array.from({ length: 10 }, (_, i) => ({
      ...newSlide(i === 0 ? "cover" : "bullets"),
      id: "slide-" + i,
      title: "Topic " + (i + 1),
      body: "Original points " + i,
      notes: "Speaker " + i,
      objects: [
        {
          id: "object-" + i,
          kind: "text",
          text: "Original design " + i,
          x: 30,
          y: 30,
          w: 200,
          h: 50,
          size: 20,
          color: "#334455",
          font: "Arial",
        },
      ],
    })),
  };
  f.load.mockReset().mockImplementation(async () => f.deck);
  f.save.mockReset().mockResolvedValue(undefined);
  f.request
    .mockReset()
    .mockImplementation(async (path: string) =>
      path.includes("/permission/") ? { allowed: false } : [],
    );
  f.exportPdf.mockReset().mockResolvedValue(new Blob(["pdf"]));
  f.exportPptx.mockReset().mockResolvedValue(new Blob(["pptx"]));
  f.store = {
    document: { content: f.deck },
    history: vi.fn(async () => ({ items: [], nextBefore: null })),
    restore: vi.fn(),
    submit: vi.fn(),
  };
  Object.assign(URL, { createObjectURL: vi.fn(() => "blob:test"), revokeObjectURL: vi.fn() });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const ready = async () => {
  render(<PresentationEditor />);
  await waitFor(() =>
    expect((screen.getByLabelText("Slide heading") as HTMLInputElement).value).toBe("Topic 1"),
  );
};
const click = (name: string | RegExp) =>
  fireEvent.click(screen.getAllByRole("button", { name, exact: typeof name === "string" })[0]);
it("opens a saved review finding on its slide and highlights the matching object", async () => {
  f.linked = true;
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
  await ready();
  await waitFor(() => expect(screen.getByTestId("review-location").textContent).toBe("Slide 2 · Topic 2"));
  click("Navigate finding");
  expect((screen.getByLabelText("Slide heading") as HTMLInputElement).value).toBe("Topic 2");
  await waitFor(() => expect(document.querySelector(".review-object-highlight")).toBeTruthy());
});
it("does not navigate to stale slides", async () => {
  f.linked = true;
  f.reviewStale = true;
  await ready();
  await waitFor(() => expect(screen.getByTestId("review-location").textContent).toBe("unavailable"));
  click("Navigate finding");
  expect((screen.getByLabelText("Slide heading") as HTMLInputElement).value).toBe("Topic 1");
});
it("drags the tenth slide into fourth with intact design/content and saves the new order only on Save draft", async () => {
  await ready();
  click("Select slide 10: Topic 10");
  const store = new Map();
  const transfer = {
    effectAllowed: "",
    dropEffect: "",
    setData: (k: string, v: string) => store.set(k, v),
    getData: (k: string) => store.get(k),
  };
  fireEvent.dragStart(screen.getByRole("button", { name: "Select slide 10: Topic 10" }), {
    dataTransfer: transfer,
  });
  fireEvent.dragOver(screen.getByRole("button", { name: "Select slide 4: Topic 4" }), {
    dataTransfer: transfer,
  });
  fireEvent.drop(screen.getByRole("button", { name: "Select slide 4: Topic 4" }), {
    dataTransfer: transfer,
  });
  expect(
    screen.getByRole("button", { name: "Select slide 4: Topic 10" }).getAttribute("aria-pressed"),
  ).toBe("true");
  expect(f.save).not.toHaveBeenCalled();
  click("Save draft");
  await waitFor(() => expect(f.save).toHaveBeenCalled());
  const saved = f.save.mock.calls[0][0];
  expect(saved.slides.map((s: any) => s.id)).toEqual([
    "slide-0",
    "slide-1",
    "slide-2",
    "slide-9",
    "slide-3",
    "slide-4",
    "slide-5",
    "slide-6",
    "slide-7",
    "slide-8",
  ]);
  expect(saved.slides[3]).toEqual(f.deck.slides[9]);
  click("Undo");
  expect(screen.getByRole("button", { name: "Select slide 10: Topic 10" })).toBeTruthy();
  click("Redo");
  expect(screen.getByRole("button", { name: "Select slide 4: Topic 10" })).toBeTruthy();
});
it("rejects foreign drags, cancelled drags and out-of-range keyboard moves", async () => {
  await ready();
  const transfer = { getData: () => "foreign", setData: vi.fn(), dropEffect: "" };
  fireEvent.drop(screen.getByRole("button", { name: "Select slide 4: Topic 4" }), {
    dataTransfer: transfer,
  });
  fireEvent.dragStart(screen.getByRole("button", { name: "Select slide 1: Topic 1" }), {
    dataTransfer: transfer,
  });
  fireEvent.dragEnd(screen.getByRole("button", { name: "Select slide 1: Topic 1" }));
  fireEvent.keyDown(screen.getByRole("button", { name: "Select slide 1: Topic 1" }), {
    key: "ArrowUp",
    altKey: true,
  });
  expect(screen.getByRole("button", { name: "Select slide 1: Topic 1" })).toBeTruthy();
  fireEvent.keyDown(screen.getByRole("button", { name: "Select slide 1: Topic 1" }), {
    key: "ArrowDown",
    altKey: true,
  });
  expect(screen.getByRole("button", { name: "Select slide 2: Topic 1" })).toBeTruthy();
});
it("locks slide movement for closed submissions", async () => {
  f.linked = true;
  f.writable = false;
  await ready();
  const slide = screen.getByRole("button", { name: "Select slide 1: Topic 1" });
  expect(slide.getAttribute("draggable")).toBe("false");
  fireEvent.keyDown(slide, { key: "ArrowDown", altKey: true });
  expect(screen.getByRole("button", { name: "Select slide 1: Topic 1" })).toBeTruthy();
  expect(
    (screen.getByRole("button", { name: "Save draft", exact: true }) as HTMLButtonElement).disabled,
  ).toBe(true);
});
it("updates title, writing, captions and notes without automatic named saves", async () => {
  await ready();
  for (const [name, value] of [
    ["Presentation title", "New deck"],
    ["Slide section label", "METHOD"],
    ["Slide heading", "Voltage tests"],
    ["Slide content", "Measured 5V"],
    ["Image caption", "Bench photo"],
    ["Speaker notes", "Explain limits"],
  ]) {
    fireEvent.change(screen.getByRole("textbox", { name }), { target: { value } });
    expect((screen.getByRole("textbox", { name }) as HTMLInputElement).value).toBe(value);
  }
  expect(f.save).not.toHaveBeenCalled();
  click("Save draft");
  await waitFor(() => expect(f.save).toHaveBeenCalled());
  expect(f.save.mock.calls[0][1]).toEqual({ draftName: "New deck" });
});
it("adds, duplicates, moves and deletes slides while keeping stable identities", async () => {
  await ready();
  click("Add slide");
  expect(screen.getAllByRole("button", { name: /^Select slide / })).toHaveLength(11);
  click("Duplicate slide");
  expect(screen.getAllByRole("button", { name: /^Select slide / })).toHaveLength(12);
  click("Move slide up");
  click("Move slide down");
  click("Delete slide");
  expect(screen.getAllByRole("button", { name: /^Select slide / })).toHaveLength(11);
});
it("opens the template gallery, searches categories and retains writing on applying a built-in template", async () => {
  await ready();
  click("Explore templates");
  expect(screen.getByRole("dialog")).toBeTruthy();
  fireEvent.change(screen.getByPlaceholderText("Find a template…"), {
    target: { value: "not a design" },
  });
  expect(screen.getByText(/No designs match/)).toBeTruthy();
  fireEvent.change(screen.getByPlaceholderText("Find a template…"), { target: { value: "" } });
  click("Minimal");
  const card = screen.getAllByRole("button", { name: /^Apply / })[0] as HTMLElement;
  fireEvent.click(card);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect((screen.getByLabelText("Slide heading") as HTMLInputElement).value).toBe("Topic 1");
});
it("exports PDF and PowerPoint and explains failures without clearing writing", async () => {
  await ready();
  click("PDF");
  await screen.findByText("PDF downloaded.");
  click("PowerPoint");
  await screen.findByText("Editable PowerPoint downloaded.");
  f.exportPdf.mockRejectedValueOnce(Error("failed font"));
  click("PDF");
  await screen.findByText("Export failed: failed font");
  expect((screen.getByLabelText("Slide heading") as HTMLInputElement).value).toBe("Topic 1");
});
it("enters a presentation, navigates with keys and exits without changing the draft", async () => {
  await ready();
  click("Present");
  fireEvent.keyDown(window, { key: "ArrowRight" });
  fireEvent.keyDown(window, { key: "ArrowLeft" });
  fireEvent.keyDown(window, { key: " " });
  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.getByRole("textbox", { name: "Slide heading" })).toBeTruthy();
  expect(f.save).not.toHaveBeenCalled();
});

vi.mock("@/lib/presentationImport", () => ({
  importPowerPoint: (...a: any[]) => f.importer(...a),
}));
it("requires confirmation before replacing the canvas with imported slides", async () => {
  await ready();
  const input = document.querySelector('input[accept^=".pptx"]') as HTMLInputElement;
  const file = { name: "Uploaded.pptx", arrayBuffer: async () => new ArrayBuffer(10) };
  fireEvent.change(input, { target: { files: [] } });
  fireEvent.change(input, { target: { files: [file] } });
  await screen.findByText("Open your PowerPoint.");
  expect(f.save).not.toHaveBeenCalled();
  click("Back up current deck");
  click("Cancel");
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.change(input, { target: { files: [file] } });
  await screen.findByText("Open your PowerPoint.");
  click("Open presentation");
  await screen.findByText(
    "PowerPoint opened with its original design. Select text or photos to edit them.",
  );
  expect(f.save).not.toHaveBeenCalled();
});
it.each([Error("invalid package"), "unreadable"])(
  "preserves the current canvas after import failure %s",
  async (error) => {
    f.importer.mockRejectedValue(error);
    await ready();
    fireEvent.change(document.querySelector('input[accept^=".pptx"]')!, {
      target: { files: [{ name: "bad.pptx", arrayBuffer: async () => new ArrayBuffer(1) }] },
    });
    await screen.findByText(
      error instanceof Error ? error.message : "Could not open this PowerPoint.",
    );
    expect((screen.getByLabelText("Slide heading") as HTMLInputElement).value).toBe("Topic 1");
  },
);
it("loads shared student designs, retains current writing and lets students add an original layout", async () => {
  f.linked = true;
  f.request.mockImplementation(async (path: string) =>
    path.includes("/permission/")
      ? { allowed: false }
      : path.endsWith("/shared")
        ? { base64: "UEs=", fileName: "Shared.pptx" }
        : [{ id: "shared", name: "ShopMate", slides: 10 }],
  );
  f.importer.mockImplementation(async () => ({
    ...f.deck,
    imported: {
      package: "UEs=",
      name: "Shared.pptx",
      width: 960,
      height: 540,
      warnings: [],
      template: true,
    },
  }));
  await ready();
  click("Explore templates");
  await screen.findByRole("button", { name: "Apply ShopMate" });
  click("Student projects");
  click("Apply ShopMate");
  await screen.findByText(
    "ShopMate template applied. Your writing is preserved; save your draft when ready.",
  );
  await screen.findByRole("button", { name: "Choose template slide" });
  click("Choose template slide");
  await screen.findByRole("button", { name: "Add template layout 1" });
  click("Add template layout 1");
  expect(screen.getAllByRole("button", { name: /^Select slide / })).toHaveLength(11);
  expect(f.save).not.toHaveBeenCalled();
});
it("reports failed template loading while keeping the existing presentation", async () => {
  f.linked = true;
  f.request.mockImplementation(async (path: string) =>
    path.includes("/permission/")
      ? { allowed: false }
      : path.endsWith("/shared")
        ? Promise.reject(Error("offline"))
        : [{ id: "shared", name: "ShopMate", slides: 10 }],
  );
  await ready();
  click("Explore templates");
  await screen.findByRole("button", { name: "Apply ShopMate" });
  click("Apply ShopMate");
  await screen.findByText("Could not load this template. Your presentation is unchanged.");
  expect(f.save).not.toHaveBeenCalled();
});
it("shares explicitly, cancels stopping, then revokes only with confirmation", async () => {
  f.linked = true;
  await ready();
  await waitFor(() =>
    expect(
      (screen.getByRole("button", { name: "Allow others to use my template" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );
  click("Allow others to use my template");
  await screen.findByRole("button", { name: "Stop sharing", exact: true });
  expect(f.request).toHaveBeenCalledWith("/report-templates/presentations/permission/p", "PATCH", {
    allowed: true,
  });
  click("Stop sharing");
  click("Keep sharing");
  click("Stop sharing");
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", { name: "Stop sharing", exact: true }),
  );
  await screen.findByText("Design sharing disabled.");
  expect(f.request).toHaveBeenCalledWith("/report-templates/presentations/permission/p", "PATCH", {
    allowed: false,
  });
  expect(f.save).not.toHaveBeenCalled();
});
it("reports a sharing failure without silently claiming consent", async () => {
  f.linked = true;
  await ready();
  await waitFor(() =>
    expect(
      (screen.getByRole("button", { name: "Allow others to use my template" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );
  f.request.mockRejectedValueOnce(Error("offline"));
  click("Allow others to use my template");
  await screen.findByText("Could not save design sharing. Retry.");
  expect(screen.queryByRole("button", { name: "Stop sharing", exact: true })).toBeNull();
});
it("edits, duplicates and hides canvas objects while keeping their source slide content", async () => {
  await ready();
  fireEvent.focus(screen.getByRole("button", { name: "Select text: Original design 0" }));
  fireEvent.change(screen.getByLabelText("Selected text"), {
    target: { value: "Revised measurement" },
  });
  click("Duplicate element");
  expect((screen.getByLabelText("Selected text") as HTMLTextAreaElement).value).toBe(
    "Revised measurement",
  );
  click("Delete element");
  expect(screen.queryByLabelText("Selected text")).toBeNull();
  click("Add text");
  fireEvent.change(screen.getByLabelText("Selected text"), {
    target: { value: "Additional observation" },
  });
  click("Save draft");
  await waitFor(() => expect(f.save).toHaveBeenCalled());
  expect(
    f.save.mock.calls[0][0].slides[0].objects.some((o: any) => o.text === "Additional observation"),
  ).toBe(true);
});
it("confirms local presentation submission and reopens the editable copy explicitly", async () => {
  await ready();
  click("Review & submit");
  expect(f.save).not.toHaveBeenCalled();
  click("Submit presentation");
  await screen.findByText("Presentation submission saved on this device.");
  expect(f.save.mock.calls[0][1]).toBeUndefined();
  click("Edit submission");
  expect(
    screen.getByText("Submission reopened for editing. Save or submit again when ready."),
  ).toBeTruthy();
});
it("keeps an unconfirmed submission available for retry without a duplicate draft bookmark", async () => {
  f.linked = true;
  f.store.submissionPending = true;
  f.store.submit.mockRejectedValueOnce(Error("network"));
  await ready();
  click("Review & submit");
  click("Submit presentation");
  await screen.findByText(
    "Submission was not confirmed. Retry with the same draft; your work is preserved.",
  );
  expect(f.save).not.toHaveBeenCalled();
  click("Submit presentation");
  await screen.findByText("Presentation submitted to the project.");
});
it("supports backup restoration and rejects malformed/oversized backups", async () => {
  await ready();
  click("Download editable backup");
  click("Restore a backup");
  const input = document.querySelector('input[accept="application/json,.json"]')!;
  fireEvent.change(input, { target: { files: [{ size: 1, text: async () => "{bad" }] } });
  await screen.findByText("That backup could not be restored. Choose a valid presentation backup.");
  fireEvent.change(input, {
    target: { files: [{ size: 60 * 1024 * 1024, text: async () => JSON.stringify(f.deck) }] },
  });
  await screen.findByText("That backup could not be restored. Choose a valid presentation backup.");
  fireEvent.change(input, {
    target: {
      files: [
        { size: 100, text: async () => JSON.stringify({ ...f.deck, title: "Recovered deck" }) },
      ],
    },
  });
  await screen.findByText("Backup restored. Save your draft to keep it.");
  expect(
    (screen.getByRole("textbox", { name: "Presentation title" }) as HTMLInputElement).value,
  ).toBe("Recovered deck");
  expect(f.save).not.toHaveBeenCalled();
});
it("exports an archived original PowerPoint without rebuilding its design", async () => {
  f.linked = true;
  f.archived = true;
  f.writable = false;
  f.deck.imported = {
    package: "UEs=",
    name: "Original.pptx",
    width: 960,
    height: 540,
    warnings: [],
  };
  await ready();
  click("PowerPoint");
  await screen.findByText("Original submitted PowerPoint downloaded without changes.");
  expect(f.exportPptx).not.toHaveBeenCalled();
});
it("keeps both submitted feedback entries visible and preserves local writing on failed cloud save", async () => {
  f.linked = true;
  f.feedback = [
    { id: "f1", body: "First feedback", createdAt: "2026-12-05" },
    { id: "f2", body: "Second feedback", createdAt: "2026-12-06" },
  ];
  await ready();
  expect(screen.getByLabelText("Supervisor feedback").textContent).toContain("First feedback");
  expect(screen.getByLabelText("Supervisor feedback").textContent).toContain("Second feedback");
  f.save.mockRejectedValueOnce(Error("conflict"));
  fireEvent.change(screen.getByRole("textbox", { name: "Slide heading" }), {
    target: { value: "Keep my local edit" },
  });
  click("Save draft");
  await screen.findByText(/Could not save the project presentation/);
  expect((screen.getByLabelText("Slide heading") as HTMLInputElement).value).toBe(
    "Keep my local edit",
  );
});
it("keeps the original project writing while changing slide layout, colors and element positions", async () => {
  await ready();
  click("Use Blue Studio colors");
  fireEvent.change(screen.getByLabelText("Custom accent color"), { target: { value: "#123456" } });
  const layouts = screen.getByLabelText("Slide layouts");
  for (const button of within(layouts).getAllByRole("button")) fireEvent.click(button);
  fireEvent.focus(screen.getByRole("button", { name: /^Select text: Topic 1$/ }));
  fireEvent.change(screen.getByLabelText("Element x"), { target: { value: "321" } });
  click("Reset element layout");
  expect((screen.getByLabelText("Element x") as HTMLInputElement).value).not.toBe("321");
  click("Save draft");
  await waitFor(() => expect(f.save).toHaveBeenCalled());
  expect(f.save.mock.calls[0][0]).toMatchObject({ theme: "blueprint", accent: "#123456" });
});
it("resets an imported source object to its original baseline without deleting its source reference", async () => {
  const object = f.deck.slides[0].objects[0];
  object.source = { part: "ppt/slides/slide1.xml", shapeId: "1", baseline: JSON.stringify(object) };
  f.deck.imported = {
    package: "UEs=",
    name: "Original.pptx",
    width: 960,
    height: 540,
    warnings: [],
  };
  await ready();
  fireEvent.focus(screen.getByRole("button", { name: "Select text: Original design 0" }));
  fireEvent.change(screen.getByLabelText("Selected text"), {
    target: { value: "Changed source text" },
  });
  click("Reset element layout");
  expect((screen.getByLabelText("Selected text") as HTMLTextAreaElement).value).toBe(
    "Original design 0",
  );
});
it.each(["success", "error"])("adds validated images to the editable slide (%s)", async (mode) => {
  vi.stubGlobal(
    "FileReader",
    class {
      result = "data:image/png;base64,aA==";
      onload: any;
      readAsDataURL() {
        this.onload();
      }
    },
  );
  vi.stubGlobal(
    "Image",
    class {
      width = 2800;
      height = 1600;
      onload: any;
      onerror: any;
      set src(_value: string) {
        mode === "error" ? this.onerror() : this.onload();
      }
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: vi.fn(),
  } as any);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,aA==");
  await ready();
  click("Add image");
  const input = document.querySelector('input[accept="image/png,image/jpeg"]')!;
  fireEvent.change(input, {
    target: { files: [new File(["png"], "x.png", { type: "image/png" })] },
  });
  if (mode === "error") {
    await screen.findByText("This image could not be opened.");
    return;
  }
  await screen.findByRole("button", { name: "Remove slide image" });
  fireEvent.change(input, {
    target: { files: [new File(["png"], "y.png", { type: "image/png" })] },
  });
  await screen.findByLabelText("Image fitting");
  click("Remove slide image");
  click("Save draft");
  await waitFor(() => expect(f.save).toHaveBeenCalled());
  expect(f.save.mock.calls[0][0].slides[0].objects.some((o: any) => o.kind === "image")).toBe(true);
  vi.unstubAllGlobals();
});
it("rejects oversized/unsupported images and malformed presentation backups without saving", async () => {
  await ready();
  const input = document.querySelector('input[accept="image/png,image/jpeg"]')!;
  fireEvent.change(input, { target: { files: [] } });
  fireEvent.change(input, {
    target: { files: [new File(["x"], "x.exe", { type: "application/exe" })] },
  });
  await screen.findByText("Choose a JPG or PNG image up to 5 MB.");
  const big = new File(["png"], "x.png", { type: "image/png" });
  Object.defineProperty(big, "size", { value: 6 * 1024 * 1024 });
  fireEvent.change(input, { target: { files: [big] } });
  const backup = document.querySelector('input[accept="application/json,.json"]')!;
  fireEvent.change(backup, { target: { files: [] } });
  fireEvent.change(backup, {
    target: { files: [{ size: 10, text: async () => JSON.stringify({ title: "incomplete" }) }] },
  });
  await screen.findByText("That backup could not be restored. Choose a valid presentation backup.");
  expect(f.save).not.toHaveBeenCalled();
});
it("keeps a recoverable fallback if IndexedDB fails, and reports exhausted browser storage", async () => {
  await ready();
  f.save.mockRejectedValue(Error("indexeddb"));
  click("Save draft");
  await screen.findByText(
    "Draft saved in Saved drafts, including element positions and original PowerPoint.",
  );
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw Error("quota");
  });
  click("Save draft");
  await screen.findByText(
    "Could not save this draft. Download an editable backup to keep your work.",
  );
});
it("reports presentation load failures and requires complete titles/slide count before submit", async () => {
  f.load.mockRejectedValueOnce(Error("offline"));
  render(<PresentationEditor />);
  await screen.findByText(
    "Could not load the project presentation. Reload and retry; no changes were saved.",
  );
  fireEvent.change(screen.getByLabelText("Presentation title"), { target: { value: "" } });
  click("Review & submit");
  expect(
    (screen.getByRole("button", { name: "Submit presentation" }) as HTMLButtonElement).disabled,
  ).toBe(true);
  click("Preview full deck");
  click("Next slide");
  click("Previous slide");
  click("Minimize presentation");
  expect(screen.queryByRole("button", { name: "Minimize presentation" })).toBeNull();
});
it("continues presenting when fullscreen permission is denied and exits fullscreen when minimized", async () => {
  const request = vi.fn().mockRejectedValueOnce(Error("denied")).mockResolvedValueOnce(undefined);
  Object.defineProperty(document.documentElement, "requestFullscreen", {
    configurable: true,
    value: request,
  });
  Object.defineProperty(document, "exitFullscreen", {
    configurable: true,
    value: vi.fn(async () => {}),
  });
  await ready();
  click("Present");
  await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  click("Minimize presentation");
  click("Present");
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  Object.defineProperty(document, "fullscreenElement", {
    configurable: true,
    value: document.documentElement,
  });
  click("Minimize presentation");
  expect(document.exitFullscreen).toHaveBeenCalled();
  Object.defineProperty(document, "fullscreenElement", { configurable: true, value: null });
  delete (document.documentElement as any).requestFullscreen;
});

it("starts a fresh linked idea without creating a named saved snapshot", async () => {
  f.linked = true;
  await ready();
  click("Start new");
  click("Start new without saving");
  await waitFor(() => expect(f.save).toHaveBeenCalled());
  expect(f.save.mock.calls[0][1]).toEqual({ startNew: true });
  expect(f.save.mock.calls[0][0].slides).toHaveLength(1);
  expect(screen.getByLabelText("Slide heading")).toHaveProperty("value", "CropBot");
});
it.each(["valid", "invalid", "failure"])(
  "restores version content only when it can be loaded safely: %s",
  async (mode) => {
    f.linked = true;
    f.store.history.mockResolvedValue({
      items: [{ id: "v1", number: 1, savedAt: "2026-12-01T10:00:00Z" }],
      nextBefore: null,
    });
    await ready();
    click("Version history");
    await screen.findByText(/Version 1 ·/);
    click("Restore");
    if (mode === "failure") f.store.restore.mockRejectedValueOnce(Error("stale"));
    else
      f.load.mockResolvedValueOnce(
        mode === "valid"
          ? {
              ...f.deck,
              title: "Earlier project",
              slides: [{ ...f.deck.slides[0], title: "Restored slide" }],
            }
          : { title: "broken" },
      );
    click(/Confirm restore/);
    await waitFor(() => expect(f.store.restore).toHaveBeenCalledWith("v1"));
    if (mode === "valid")
      await screen.findByText("Earlier version restored as a new project draft.");
    else
      await screen.findByText(
        "Restore was not confirmed. Your earlier versions are preserved; reload and retry.",
      );
    if (mode !== "valid")
      expect(screen.getByLabelText("Slide heading")).toHaveProperty("value", "Topic 1");
  },
);

it("edits generated layout text without keeping stale canvas overrides", async () => {
  f.deck.slides[0] = {
    ...f.deck.slides[0],
    objects: undefined,
    positions: {
      title: { x: 40, y: 40, w: 400, h: 60, text: "Stale title" },
      body: { x: 40, y: 140, w: 400, h: 100, text: "Stale body" },
    },
    kicker: "",
    caption: "",
  };
  await ready();
  fireEvent.change(screen.getByLabelText("Slide heading"), {
    target: { value: "Measured result" },
  });
  fireEvent.change(screen.getByLabelText("Slide content"), { target: { value: "Voltage is 5V" } });
  for (const layout of ["Key points", "Image & story", "Results", "Closing", "Cover"]) {
    const button = within(screen.getByLabelText("Slide layouts")).queryByRole("button", {
      name: layout,
    });
    if (button) fireEvent.click(button);
  }
  click("Save draft");
  await waitFor(() => expect(f.save).toHaveBeenCalled());
  const slide = f.save.mock.calls[0][0].slides[0];
  expect(slide.positions.title.text).toBeUndefined();
  expect(slide.positions.body.text).toBeUndefined();
  expect(slide.title).toBe("Measured result");
  expect(slide.body).toBe("Voltage is 5V");
});
it("keeps linked edits visible after a server save failure and saves successfully after retry", async () => {
  f.linked = true;
  await ready();
  fireEvent.change(screen.getByLabelText("Slide heading"), {
    target: { value: "Retry-safe writing" },
  });
  f.save.mockRejectedValueOnce(Error("stale"));
  click("Save draft");
  await screen.findByText(
    "Could not save the project presentation. It may have changed or been locked. Reload before retrying; your edits remain on screen.",
  );
  expect(screen.getByLabelText("Slide heading")).toHaveProperty("value", "Retry-safe writing");
  click("Dismiss presentation notice");
  click("Save draft");
  await screen.findByText(
    "Draft saved in Saved drafts, including element positions and original PowerPoint.",
  );
});
it("does not import a syntactically valid backup with unsafe slide content", async () => {
  await ready();
  const unsafe = {
    ...f.deck,
    slides: [{ ...f.deck.slides[0], objects: [{ ...f.deck.slides[0].objects[0], w: -1 }] }],
  };
  fireEvent.change(document.querySelector('input[accept="application/json,.json"]')!, {
    target: { files: [{ size: 200, text: async () => JSON.stringify(unsafe) }] },
  });
  await screen.findByText("That backup could not be restored. Choose a valid presentation backup.");
  expect(screen.getByLabelText("Slide heading")).toHaveProperty("value", "Topic 1");
  expect(f.save).not.toHaveBeenCalled();
});

it.each([true, false])(
  "reuses imported slide source geometry when duplicating and adding: %s",
  async (hasSource) => {
    f.deck.imported = {
      package: "UEs=",
      name: "Original.pptx",
      width: 960,
      height: 540,
      warnings: [],
    };
    if (hasSource) f.deck.slides[1].sourcePart = "ppt/slides/slide2.xml";
    await ready();
    click("Duplicate slide");
    click("Add slide");
    click("Save draft");
    await waitFor(() => expect(f.save).toHaveBeenCalled());
    expect(f.save.mock.calls[0][0].slides).toHaveLength(12);
    expect(f.save.mock.calls[0][0].slides.some((s: any) => s.id === "slide-0")).toBe(true);
  },
);
it("retries an already pending linked submission without adding a redundant working save", async () => {
  f.linked = true;
  f.store.submissionPending = true;
  await ready();
  click("Review & submit");
  click("Submit presentation");
  await waitFor(() => expect(f.store.submit).toHaveBeenCalledOnce());
  expect(f.save).not.toHaveBeenCalled();
});
it("keeps the original deck on a refused start-new request", async () => {
  f.linked = true;
  f.save.mockRejectedValue(Error("locked"));
  await ready();
  click("Start new");
  click("Start new without saving");
  await screen.findByText("The draft could not be opened. Your current work is unchanged; retry.");
  expect(screen.getByLabelText("Slide heading")).toHaveProperty("value", "Topic 1");
});
it("explains an unexpected export failure without discarding the deck", async () => {
  f.exportPdf.mockRejectedValue("worker unavailable");
  await ready();
  click("PDF");
  await screen.findByText("Export failed: Please try again.");
  expect(screen.getByLabelText("Slide heading")).toHaveProperty("value", "Topic 1");
});

it.each(["older", "missing-time", "newer", "linked"])(
  "selects the authoritative loaded deck without replacing newer local work: %s",
  async (mode) => {
    const local = {
      ...f.deck,
      savedAt: "2026-12-06T10:00:00Z",
      slides: [{ ...f.deck.slides[0], title: "Newer local idea" }],
    };
    localStorage.setItem("hardwaremate.presentation.draft.v1", JSON.stringify(local));
    f.linked = mode === "linked";
    f.load.mockResolvedValue({
      ...f.deck,
      savedAt:
        mode === "missing-time"
          ? undefined
          : mode === "newer"
            ? "2026-12-07T10:00:00Z"
            : "2026-12-01T10:00:00Z",
    });
    await act(async () => {
      render(<PresentationEditor />);
    });
    expect(screen.getByLabelText("Slide heading")).toHaveProperty(
      "value",
      mode === "linked" || mode === "newer" ? "Topic 1" : "Newer local idea",
    );
    expect(f.save).not.toHaveBeenCalled();
  },
);
it.each([null, { title: "unsafe", slides: [] }])(
  "keeps the usable starter when no safe stored deck is available",
  async (value) => {
    f.load.mockResolvedValue(value);
    await act(async () => {
      render(<PresentationEditor />);
    });
    expect(screen.getByLabelText("Presentation title")).toHaveProperty("value", "CropBot");
    expect(f.save).not.toHaveBeenCalled();
  },
);
