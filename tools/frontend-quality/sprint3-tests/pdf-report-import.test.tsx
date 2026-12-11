import { it, expect, vi, beforeEach, afterEach } from "vitest";
const m = vi.hoisted(() => {
  const dispose = vi.fn(async () => {});
  const items = (label: string) => [
    { str: label, transform: [12, 0, 0, 12, 60, 750], width: 100 },
    { str: "Body text remains editable.", transform: [12, 0, 0, 12, 60, 700], width: 160 },
  ];
  const viewport = {
    width: 595,
    height: 842,
    convertToViewportPoint: (x: number, y: number) => [x, 842 - y],
  };
  const doc = {
    numPages: 3,
    dispose,
    getPage: vi.fn(async (n: number) => ({
      getViewport: () => viewport,
      getTextContent: async () => ({ items: items(n === 2 ? "Abstract" : "Methodology") }),
      render: () => ({ promise: Promise.resolve() }),
      getOperatorList: async () => ({
        fnArray: [1, 3, 4, 4, 2],
        argsArray: [[], [100, 0, 0, 80, 80, 400], ["img"], ["img"], []],
      }),
    })),
  };
  return { doc, items, viewport, open: vi.fn(async () => doc) };
});
vi.mock("../../../shared/reports/pdf-edit", () => ({ openPdf: m.open }));
vi.mock("pdfjs-dist", () => ({
  OPS: { save: 1, restore: 2, transform: 3, paintImageXObject: 4, paintInlineImageXObject: 5 },
  Util: { transform: (_a: any, b: any) => b },
}));
import {
  sectionForHeading,
  linesFromText,
  textBlocks,
  importPdfReport,
} from "../../../shared/reports/pdf-report-import";
beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: vi.fn(),
  } as any);
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,test");
  m.open.mockImplementation(async () => m.doc);
});
afterEach(() => vi.restoreAllMocks());
it.each([
  ["ABSTRACT", "abstract"],
  ["Chapter 3 Methodology", "methodology"],
  ["4 Results and Analysis", "results"],
  ["Acknowledgements", "acknowledgment"],
  ["List of Abbreviations", "abbreviations"],
  ["Unrelated sentence", undefined],
])("maps a real heading %s", (value, id) => expect(sectionForHeading(value)).toBe(id));
it("groups split text lines and detects actual gaps between table columns", () => {
  const line = linesFromText(
    [
      { str: "hello", transform: [12, 0, 0, 12, 10, 700], width: 25 },
      { str: "world", transform: [12, 0, 0, 12, 40, 700], width: 30 },
      { str: "column", transform: [12, 0, 0, 12, 200, 700], width: 40 },
      { str: " ", transform: [] },
      { type: "mark" },
    ],
    m.viewport,
  );
  expect(line).toHaveLength(1);
  expect(line[0].cells).toEqual(["hello world", "column"]);
});
it("retains paragraphs, subsection headings and editable table cells", () => {
  const l = (text: string, y: number, cells = [text]) => ({
    text,
    x: 10,
    y,
    height: 12,
    size: 12,
    cells,
  });
  const blocks = textBlocks(
    [
      l("Paragraph one", 10),
      l("Second paragraph", 40),
      l("3.1 Design", 55),
      l("A B", 70, ["A", "B"]),
      l("C D", 85, ["C", "D"]),
      l("E F", 100, ["E", "F"]),
    ],
    2,
  );
  expect(blocks.map((b) => b.kind)).toEqual(["paragraph", "paragraph", "heading", "table"]);
  expect(blocks[3].rows).toEqual([
    ["A", "B"],
    ["C", "D"],
    ["E", "F"],
  ]);
  expect(blocks.every((b) => b.sourcePage === 2)).toBe(true);
});
it("extracts images once and keeps body text in its own original-editor section", async () => {
  const progress = vi.fn();
  const result = await importPdfReport(new Uint8Array([1]), progress);
  expect(result.pages).toBe(3);
  expect(result.images).toBe(2);
  expect(
    result.sections
      .find((s) => s.id === "abstract")
      ?.blocks.some((b) => b.text.includes("Body text")),
  ).toBe(true);
  expect(
    result.sections.find((s) => s.id === "methodology")?.blocks.some((b) => b.kind === "image"),
  ).toBe(true);
  expect(progress).toHaveBeenLastCalledWith(3, 3);
  expect(m.doc.dispose).toHaveBeenCalled();
});
it("does not claim to convert an image-only PDF to editable text", async () => {
  m.open.mockResolvedValueOnce({
    ...m.doc,
    getPage: async () => ({
      getViewport: () => m.viewport,
      getTextContent: async () => ({ items: [] }),
      render: () => ({ promise: Promise.resolve() }),
      getOperatorList: async () => ({ fnArray: [], argsArray: [] }),
    }),
  });
  await expect(importPdfReport(new Uint8Array([1]))).rejects.toThrow("OCR");
  expect(m.doc.dispose).toHaveBeenCalled();
});
it("excludes the old index pages instead of mixing their entries with body text", async () => {
  m.open.mockResolvedValueOnce({
    ...m.doc,
    numPages: 4,
    getPage: async (n: number) => ({
      getViewport: () => m.viewport,
      getTextContent: async () => ({
        items: m.items(
          n === 2 ? "TABLE OF CONTENTS" : n === 3 ? "Chapter title . . . . . . 12" : "Abstract",
        ),
      }),
      render: () => ({ promise: Promise.resolve() }),
      getOperatorList: async () => ({ fnArray: [], argsArray: [] }),
    }),
  });
  const result = await importPdfReport(new Uint8Array([1]));
  expect(result.skippedIndexes).toEqual([2, 3]);
  expect(result.textPages).toBe(1);
});
it("cleans up a failed conversion without producing a draft", async () => {
  vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValueOnce(null);
  await expect(importPdfReport(new Uint8Array([1]))).rejects.toThrow("Image extraction");
  expect(m.doc.dispose).toHaveBeenCalled();
});
