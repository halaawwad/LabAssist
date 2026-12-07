import { beforeEach, afterEach, it, expect, vi } from "vitest";
const mocks = vi.hoisted(() => {
  const font = { widthOfTextAtSize: (text: string, size: number) => text.length * size * 0.5 };
  const target = { drawImage: vi.fn(), drawText: vi.fn() };
  const out = {
    registerFontkit: vi.fn(),
    embedFont: vi.fn(async () => font),
    embedPng: vi.fn(async () => ({})),
    addPage: vi.fn(() => target),
    copyPages: vi.fn(async () => [{}]),
    save: vi.fn(async () => new Uint8Array([1, 2])),
  };
  const page = {
    getViewport: vi.fn(() => ({
      width: 595,
      height: 842,
      convertToViewportPoint: (x: number, y: number) => [x, 842 - y],
    })),
    getTextContent: vi.fn(async () => ({
      items: [
        { str: "Original", transform: [14, 0, 0, 14, 60, 700], width: 70 },
        { str: "Keep text", transform: [14, 0, 0, 14, 60, 600], width: 70 },
        { str: " ", transform: [] },
        { type: "mark" },
      ],
    })),
    render: vi.fn(() => ({ promise: Promise.resolve() })),
  };
  const pdf = { numPages: 2, getPage: vi.fn(async () => page) };
  const destroy = vi.fn(async () => {});
  return {
    font,
    target,
    out,
    page,
    pdf,
    destroy,
    getDocument: vi.fn(() => ({ promise: Promise.resolve(pdf), destroy })),
    load: vi.fn(async () => ({})),
  };
});
vi.mock("pdf-lib", () => ({
  PDFDocument: { create: vi.fn(async () => mocks.out), load: mocks.load },
  rgb: (r: number, g: number, b: number) => ({ r, g, b }),
}));
// The real worker is exercised by browser/build checks; this unit test mocks PDF.js.
vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({ default: "/test-pdf-worker.mjs" }));
vi.mock("pdfjs-dist", () => ({
  getDocument: mocks.getDocument,
  GlobalWorkerOptions: { workerSrc: "" },
}));
import { openPdf, pageText, buildEditedPdf } from "../../../shared/reports/pdf-edit";
const change = {
  id: 0,
  page: 1,
  text: "New text",
  x: 60,
  y: 128,
  width: 200,
  height: 60,
  size: 14,
  color: "#123456",
  background: "#ffffff",
};
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) })),
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    fillStyle: "",
    fillRect: vi.fn(),
  } as any);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,test");
  mocks.pdf.getPage.mockImplementation(async () => mocks.page);
  mocks.page.render.mockImplementation(() => ({ promise: Promise.resolve() }));
  mocks.out.embedFont.mockImplementation(async () => mocks.font);
  mocks.page.getTextContent.mockImplementation(async () => ({
    items: [
      { str: "Original", transform: [14, 0, 0, 14, 60, 700], width: 70 },
      { str: "Keep text", transform: [14, 0, 0, 14, 60, 600], width: 70 },
      { str: " ", transform: [] },
      { type: "mark" },
    ],
  }));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it("loads a separate byte copy and disposes the loading task", async () => {
  const bytes = new Uint8Array([1]);
  const doc = await openPdf(bytes);
  expect(mocks.getDocument.mock.calls[0][0].data).not.toBe(bytes);
  await doc.dispose();
  expect(mocks.destroy).toHaveBeenCalled();
});
it("extracts only real text and maps baseline coordinates to the page", async () => {
  expect(await pageText(mocks.pdf as any, 1)).toEqual([
    { id: 0, text: "Original", x: 60, y: 128, width: 70, height: 18.2, size: 14 },
    { id: 1, text: "Keep text", x: 60, y: 228, width: 70, height: 18.2, size: 14 },
  ]);
});
it("copies unchanged pages and omits replaced text from the searchable layer", async () => {
  expect(await buildEditedPdf(new Uint8Array([1]), [change])).toEqual(new Uint8Array([1, 2]));
  const texts = mocks.target.drawText.mock.calls.map((c) => c[0]);
  expect(texts).not.toContain("Original");
  expect(texts).toContain("Keep text");
  expect(texts).toContain("New text");
  expect(mocks.out.copyPages).toHaveBeenCalledWith({}, [1]);
  expect(mocks.destroy).toHaveBeenCalled();
});
it("supports deletion, line breaks, wrapping and invalid color fallback", async () => {
  await buildEditedPdf(new Uint8Array([1]), [
    {
      ...change,
      text: "First line\nsecond line wraps here",
      width: 75,
      height: 200,
      color: "invalid",
    },
    { ...change, page: 2, text: "" },
  ]);
  expect(mocks.target.drawText.mock.calls.some((c) => c[0] === "First line")).toBe(true);
  expect(mocks.out.copyPages).not.toHaveBeenCalled();
});
it("rejects overflowing text rather than silently clipping content", async () => {
  await expect(
    buildEditedPdf(new Uint8Array([1]), [{ ...change, text: "word ".repeat(40), height: 5 }]),
  ).rejects.toThrow("Text exceeds");
  expect(mocks.destroy).toHaveBeenCalled();
});
it("rejects an empty edit set and unavailable fonts", async () => {
  await expect(buildEditedPdf(new Uint8Array(), [])).rejects.toThrow("at least one");
  vi.mocked(fetch).mockResolvedValueOnce({ ok: false } as any);
  await expect(buildEditedPdf(new Uint8Array([1]), [change])).rejects.toThrow("font");
});
it("cleans up the PDF after a rendering failure or missing canvas", async () => {
  mocks.page.render.mockImplementationOnce(() => ({
    promise: Promise.reject(Error("render failed")),
  }));
  await expect(buildEditedPdf(new Uint8Array([1]), [change])).rejects.toThrow("render failed");
  expect(mocks.destroy).toHaveBeenCalled();
  vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValueOnce(null);
  await expect(buildEditedPdf(new Uint8Array([1]), [change])).rejects.toThrow("Canvas");
});
