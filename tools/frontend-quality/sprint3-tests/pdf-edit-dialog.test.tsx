import { render, screen, fireEvent, waitFor, cleanup, act } from "@testing-library/react";
import { vi, it, expect, beforeEach, afterEach } from "vitest";
const m = vi.hoisted(() => {
  const render = vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() }));
  const doc = {
    numPages: 2,
    getPage: vi.fn(async () => ({ getViewport: () => ({ width: 595, height: 842 }), render })),
    dispose: vi.fn(async () => {}),
  };
  return {
    doc,
    render,
    open: vi.fn(async () => doc),
    text: vi.fn(async () => [
      { id: 0, text: "Original", x: 60, y: 100, width: 100, height: 20, size: 12 },
    ]),
    build: vi.fn(async () => new Uint8Array([1, 2, 3])),
  };
});
vi.mock("../../../shared/reports/pdf-edit", () => ({
  openPdf: m.open,
  pageText: m.text,
  buildEditedPdf: m.build,
}));
import { PdfEditDialog } from "../../../shared/reports/PdfEditDialog";
const file = { base64: btoa("%PDF-demo"), name: "Report.pdf", sha256: "hash" };
function setup(options: any = {}) {
  const onClose = vi.fn(),
    client: any = {
      account: { id: "student" },
      authorizedRequest: vi.fn(async (path: string, method?: string) =>
        method === "POST"
          ? { document: { revision: 2 } }
          : path.endsWith("/window")
            ? { isOpen: true }
            : { state: "DRAFT", revision: 1 },
      ),
    };
  if (options.request) client.authorizedRequest.mockImplementation(options.request);
  const view = render(
    <PdfEditDialog client={client} projectId="p" file={file} onClose={onClose} />,
  );
  return { client, onClose, ...view };
}
async function select() {
  fireEvent.click(await screen.findByRole("button", { name: "Edit text: Original" }));
  return screen.getByRole("textbox", { name: "Replacement text" });
}
beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value: function () {
      this.setAttribute("open", "");
    },
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as any);
  m.open.mockImplementation(async () => m.doc);
  m.text.mockImplementation(async () => [
    { id: 0, text: "Original", x: 60, y: 100, width: 100, height: 20, size: 12 },
  ]);
  m.render.mockImplementation(() => ({ promise: Promise.resolve(), cancel: vi.fn() }));
  m.build.mockImplementation(async () => new Uint8Array([1, 2, 3]));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
it("applies a text change and saves a new revision with the captured revision", async () => {
  const { client, onClose } = setup();
  const box = await select();
  fireEvent.change(box, { target: { value: "Updated" } });
  for (const key of ["size", "width", "height"])
    fireEvent.change(screen.getByLabelText(key), { target: { value: "30" } });
  fireEvent.change(screen.getByLabelText("Text color"), { target: { value: "#112233" } });
  fireEvent.change(screen.getByLabelText("Background"), { target: { value: "#eeeeee" } });
  fireEvent.click(screen.getByRole("button", { name: "Apply text change" }));
  expect(screen.getByText("1 applied changes")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Save edited PDF" }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  const call = client.authorizedRequest.mock.calls.find((c: any) => c[1] === "POST");
  expect(call[2].get("expectedRevision")).toBe("1");
  expect(call[2].get("file").name).toBe("Report-edited.pdf");
});
it("selects an applied change and discards it without writing to the API", async () => {
  const { client } = setup();
  await select();
  fireEvent.click(screen.getByRole("button", { name: "Apply text change" }));
  fireEvent.click(screen.getByRole("button", { name: "Original", exact: true }));
  fireEvent.click(screen.getByRole("button", { name: "Discard this change" }));
  expect(screen.getByRole("button", { name: "Save edited PDF" })).toBeDisabled();
  expect(client.authorizedRequest.mock.calls.some((c: any) => c[1] === "POST")).toBe(false);
});
it("navigates page buttons and page numbers, ignoring invalid numbers", async () => {
  setup();
  await select();
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  await waitFor(() => expect(m.doc.getPage).toHaveBeenCalledWith(2));
  fireEvent.click(screen.getByRole("button", { name: "Previous" }));
  fireEvent.change(screen.getByRole("spinbutton", { name: /Page/ }), { target: { value: "2" } });
  fireEvent.change(screen.getByRole("spinbutton", { name: /Page/ }), { target: { value: "9" } });
  expect(screen.getByRole("spinbutton", { name: /Page/ })).toHaveValue(2);
});
it.each([
  { state: "SUBMITTED" },
  { window: { isOpen: false } },
  { window: { isOpen: true, closesAt: "2000-01-01" } },
])("blocks locked or expired reports %j", async (config) => {
  setup({
    request: async (path: string) =>
      path.endsWith("/window")
        ? (config.window ?? { isOpen: true })
        : { state: config.state ?? "DRAFT", revision: 1 },
  });
  expect(await screen.findByRole("alert")).toHaveTextContent("Editing is closed");
  expect(screen.getByRole("button", { name: "Save edited PDF" })).toBeDisabled();
});
it("shows source loading failures", async () => {
  m.open.mockRejectedValueOnce(Error("Bad PDF"));
  setup();
  expect(await screen.findByRole("alert")).toHaveTextContent("Bad PDF");
});
it("shows rendering failures and saves nothing", async () => {
  m.render.mockImplementationOnce(() => ({
    promise: Promise.reject(Error("Render failed")),
    cancel: vi.fn(),
  }));
  setup();
  expect(await screen.findByRole("alert")).toHaveTextContent("Render failed");
});
it.each([new Error("Export failed"), { status: 409 }, { status: 500 }])(
  "keeps applied changes if export or upload fails %j",
  async (error) => {
    const { client, onClose } = setup();
    await select();
    fireEvent.click(screen.getByRole("button", { name: "Apply text change" }));
    if (error instanceof Error) m.build.mockRejectedValueOnce(error);
    else client.authorizedRequest.mockRejectedValueOnce(error);
    fireEvent.click(screen.getByRole("button", { name: "Save edited PDF" }));
    await screen.findByRole("alert");
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText("1 applied changes")).toBeTruthy();
  },
);
it("does not upload after an account switch during export", async () => {
  const { client, onClose } = setup();
  let done: any;
  m.build.mockImplementationOnce(() => new Promise((r) => (done = r)));
  await select();
  fireEvent.click(screen.getByRole("button", { name: "Apply text change" }));
  fireEvent.click(screen.getByRole("button", { name: "Save edited PDF" }));
  client.account = { id: "other" };
  await act(async () => done(new Uint8Array([1])));
  expect(client.authorizedRequest.mock.calls.some((c: any) => c[1] === "POST")).toBe(false);
  expect(onClose).not.toHaveBeenCalled();
});
it("closes on Close and Escape and frees the PDF", async () => {
  const { onClose, unmount } = setup();
  await select();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  fireEvent(screen.getByRole("dialog"), new Event("cancel", { bubbles: true, cancelable: true }));
  expect(onClose).toHaveBeenCalledTimes(2);
  unmount();
  expect(m.doc.dispose).toHaveBeenCalled();
});

it("adds a positioned text box on an empty page area without changing existing text", async () => {
  setup();
  await screen.findByRole("button", { name: "Edit text: Original" });
  const page = document.querySelector(".pdf-edit-page")!;
  vi.spyOn(page, "getBoundingClientRect").mockReturnValue({
    left: 0,
    top: 0,
    width: 595,
    height: 842,
    right: 595,
    bottom: 842,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
  fireEvent.click(page, { clientX: 40, clientY: 300 });
  fireEvent.change(screen.getByRole("textbox", { name: "Replacement text" }), {
    target: { value: "Additional note" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Apply text change" }));
  expect(screen.getByRole("button", { name: "Additional note", exact: true })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Edit text: Original" })).toBeTruthy();
});
