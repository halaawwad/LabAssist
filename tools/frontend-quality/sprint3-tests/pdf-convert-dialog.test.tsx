import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, act } from "@testing-library/react";
const m = vi.hoisted(() => ({
  parsed: {
    sections: [
      {
        id: "abstract",
        title: "Abstract",
        blocks: [
          { id: "p", kind: "paragraph", text: "Real content" },
          { id: "i", kind: "image", text: "Figure", url: "data:image/jpeg;base64,test" },
          { id: "t", kind: "table", text: "Table", rows: [["A", "B"]] },
        ],
      },
    ],
    pages: 3,
    images: 1,
    tables: 1,
    skippedIndexes: [2],
    warnings: ["Check table layout"],
  },
  parse: vi.fn(),
  load: vi.fn(),
  save: vi.fn(),
  doc: { state: "DRAFT", content: { meta: { title: "CropBot", department: "CE" } } },
  window: { isOpen: true, closesAt: null },
}));
vi.mock("../../../shared/reports/pdf-report-import", () => ({
  importPdfReport: (...args: any[]) => m.parse(...args),
}));
vi.mock("../../../shared/reports/useReportWorkspace", () => ({
  ReportWorkspaceClient: class {
    document = m.doc;
    window = m.window;
    load = m.load;
    save = m.save;
  },
}));
import { PdfConvertDialog } from "../../../shared/reports/PdfConvertDialog";
const file = { base64: btoa("%PDF-test"), name: "Report.pdf", sha256: "sha" };
function setup(automatic = false) {
  const close = vi.fn(),
    client: any = {
      account: { id: "a" },
      authorizedRequest: vi.fn(async () => ({
        name: "CropBot",
        supervisors: [{ name: "Ashraf" }],
        students: [
          { name: "Noor", universityNumber: "12217844" },
          { name: "Hala", universityNumber: "12217669" },
        ],
      })),
    };
  const view = render(
    <PdfConvertDialog
      automatic={automatic}
      client={client}
      projectId="p"
      file={file}
      onClose={close}
    />,
  );
  return { ...view, client, close };
}
beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value: function () {
      this.setAttribute("open", "");
    },
  });
  m.doc = { state: "DRAFT", content: { meta: { title: "CropBot", department: "CE" } } };
  m.window = { isOpen: true, closesAt: null };
  m.load.mockResolvedValue(undefined);
  m.save.mockResolvedValue({ revision: 3 });
  m.parse.mockImplementation(async (_b, progress) => {
    progress(2, 3);
    return m.parsed;
  });
});
afterEach(cleanup);
it("previews editable content and does not replace anything before confirmation", async () => {
  const { close } = setup();
  await screen.findByText("Real content");
  expect(m.save).not.toHaveBeenCalled();
  expect(screen.getByRole("img", { name: "Figure" })).toBeTruthy();
  fireEvent.click(
    screen.getByRole("button", { name: "Use in report editor · اعتماد بالمحرر الأصلي" }),
  );
  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(m.save).toHaveBeenCalledWith(
    expect.objectContaining({
      meta: expect.objectContaining({
        title: "CropBot",
        students: [
          { name: "Noor", number: "12217844" },
          { name: "Hala", number: "12217669" },
        ],
      }),
      convertedFrom: { name: "Report.pdf", sha256: "sha", pages: 3 },
    }),
    { detachImportedSource: true },
  );
});
it.each(["submitted", "closed", "expired"])("blocks conversion for %s", async (state) => {
  if (state === "submitted") m.doc.state = "SUBMITTED";
  if (state === "closed") m.window.isOpen = false;
  if (state === "expired") m.window.closesAt = "2000-01-01";
  setup();
  expect(await screen.findByRole("alert")).toHaveTextContent("open or reopen");
  expect(m.parse).not.toHaveBeenCalled();
});
it("retains the preview after save failure and leaves the original untouched", async () => {
  m.save.mockRejectedValueOnce(Error("Revision conflict"));
  const { close } = setup();
  await screen.findByText("Real content");
  fireEvent.click(
    screen.getByRole("button", { name: "Use in report editor · اعتماد بالمحرر الأصلي" }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent("Revision conflict");
  expect(close).not.toHaveBeenCalled();
});
it("shows parsing failures and allows closing", async () => {
  m.parse.mockRejectedValueOnce(Error("Unreadable PDF"));
  const { close } = setup();
  expect(await screen.findByRole("alert")).toHaveTextContent("Unreadable PDF");
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(close).toHaveBeenCalled();
});
it("ignores a result from a previous account", async () => {
  let done: any;
  m.parse.mockImplementationOnce(() => new Promise((r) => (done = r)));
  const { client } = setup();
  await waitFor(() => expect(m.parse).toHaveBeenCalled());
  client.account = { id: "other" };
  await act(async () => done(m.parsed));
  expect(screen.queryByText("Real content")).toBeNull();
  expect(m.save).not.toHaveBeenCalled();
});
it("uses current project metadata when the uploaded PDF has no editable cover metadata", async () => {
  m.doc = { state: "DRAFT", content: { meta: {} } } as any;
  const { close } = setup();
  await screen.findByText("Real content");
  fireEvent.click(
    screen.getByRole("button", { name: "Use in report editor · اعتماد بالمحرر الأصلي" }),
  );
  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(m.save.mock.calls[0][0].meta).toMatchObject({
    title: "CropBot",
    department: "",
    specialization: "",
  });
});
it("allows cancelling the conversion preview without saving anything", async () => {
  const { close } = setup();
  await screen.findByText("Real content");
  fireEvent(screen.getByRole("dialog"), new Event("cancel", { bubbles: true, cancelable: true }));
  expect(close).toHaveBeenCalled();
  expect(m.save).not.toHaveBeenCalled();
});

it("automatically transfers text, images and tables without showing a preview dialog", async () => {
  const { close } = setup(true);
  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(m.save).toHaveBeenCalledTimes(1);
  expect(m.save).toHaveBeenCalledWith(expect.objectContaining({ sections: m.parsed.sections }), {
    detachImportedSource: true,
  });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByRole("button", { name: /Use in report editor/ })).toBeNull();
});
it("keeps automatic import errors visible instead of showing the PDF viewer or claiming success", async () => {
  m.save.mockRejectedValueOnce(Error("Revision conflict"));
  const { close } = setup(true);
  expect(await screen.findByRole("alert")).toHaveTextContent("Revision conflict");
  expect(close).not.toHaveBeenCalled();
  expect(screen.queryByRole("dialog")).toBeNull();
});
