import { openPdf } from "./pdf-edit";
export type ImportedBlock = {
  id: string;
  kind: "paragraph" | "heading" | "image" | "table";
  text: string;
  url?: string;
  size?: "large";
  rows?: string[][];
  sourcePage: number;
};
export type ImportedSection = {
  id: string;
  title: string;
  chapter?: number;
  optional?: boolean;
  blocks: ImportedBlock[];
};
const definitions = [
  ["dedication", "Dedication"],
  ["acknowledgment", "Acknowledgment"],
  ["disclaimer", "Disclaimer"],
  ["nomenclature", "Nomenclature / List of Symbols"],
  ["abbreviations", "List of Abbreviations"],
  ["abstract", "Abstract"],
  ["introduction", "Introduction", 1],
  ["background", "Theoretical Background and Previous Work", 2],
  ["methodology", "Methodology", 3],
  ["results", "Results and Analysis", 4],
  ["discussion", "Discussion", 5],
  ["conclusions", "Conclusions and Recommendations", 6],
  ["references", "References"],
  ["appendices", "Appendices"],
] as const;
export function sectionForHeading(text: string) {
  const value = text
    .replace(/^(?:chapter\s+\d+[.:\s-]*|\d+(?:\.\d+)*[.)]?\s*)/i, "")
    .trim()
    .replace(/[.:]$/, "")
    .toLowerCase();
  const patterns: Record<string, RegExp> = {
    dedication: /^dedication$/,
    acknowledgment: /^acknowledg(?:e)?ments?$/,
    disclaimer: /^disclaimer$/,
    nomenclature: /^(nomenclature|list of symbols)$/,
    abbreviations: /^(list of )?abbreviations$/,
    abstract: /^abstract$/,
    introduction: /^introduction$/,
    background:
      /^(theoretical background(?: and previous work)?|background(?: and related work)?|literature review|previous work)$/,
    methodology:
      /^(methodology|materials and methods|methodology and implementation|implementation|system design)$/,
    results: /^(results(?: and analysis| and discussion)?|results analysis)$/,
    discussion: /^discussion$/,
    conclusions: /^conclusions?(?: and recommendations| and future work)?$/,
    references: /^(references|bibliography)$/,
    appendices: /^(appendices|appendix(?: [a-z])?)$/,
  };
  return Object.entries(patterns).find(([, pattern]) => pattern.test(value))?.[0];
}
export type PdfLine = {
  text: string;
  x: number;
  y: number;
  height: number;
  size: number;
  cells: string[];
};
export function linesFromText(items: any[], viewport: any): PdfLine[] {
  const lines: {
    parts: { text: string; x: number; width: number }[];
    y: number;
    height: number;
    size: number;
  }[] = [];
  for (const item of items) {
    if (!item.str?.trim()) continue;
    const [x, baseline] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
    const size = Math.max(4, Math.hypot(item.transform[2], item.transform[3]));
    const y = baseline - size;
    let line = lines.find((l) => Math.abs(l.y - y) < Math.max(3, size * 0.3));
    if (!line) {
      line = { parts: [], y, height: size * 1.3, size };
      lines.push(line);
    }
    line.parts.push({ text: item.str, x, width: item.width });
    line.size = Math.max(line.size, size);
  }
  return lines
    .sort((a, b) => a.y - b.y)
    .map((line) => {
      const parts = line.parts.sort((a, b) => a.x - b.x),
        cells: string[] = [];
      let previous = -1;
      for (const part of parts) {
        if (previous >= 0 && part.x - previous < 30) cells[cells.length - 1] += " " + part.text;
        else cells.push(part.text);
        previous = part.x + part.width;
      }
      return {
        text: parts
          .map((p) => p.text)
          .join(" ")
          .trim(),
        x: parts[0]!.x,
        y: line.y,
        height: line.height,
        size: line.size,
        cells,
      };
    });
}
export function textBlocks(lines: PdfLine[], page: number): ImportedBlock[] {
  const result: ImportedBlock[] = [];
  let paragraph: string[] = [];
  const push = () => {
    if (paragraph.length) {
      result.push({
        id: crypto.randomUUID(),
        kind: "paragraph",
        text: paragraph.join(" "),
        sourcePage: page,
      });
      paragraph = [];
    }
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.cells.length >= 2 && line.cells.length <= 6) {
      const rows: string[][] = [];
      let end = i;
      while (
        end < lines.length &&
        lines[end]!.cells.length === line.cells.length &&
        rows.length < 30
      ) {
        rows.push(lines[end]!.cells);
        end++;
      }
      if (rows.length >= 3) {
        push();
        result.push({
          id: crypto.randomUUID(),
          kind: "table",
          text: "Imported table · page " + page,
          rows,
          sourcePage: page,
        });
        i = end - 1;
        continue;
      }
    }
    if (/^\d+(?:\.\d+)+\s+\S/.test(line.text) && line.text.length < 160) {
      push();
      result.push({ id: crypto.randomUUID(), kind: "heading", text: line.text, sourcePage: page });
      continue;
    }
    if (paragraph.length && i > 0 && line.y - lines[i - 1]!.y > line.size * 1.9) push();
    paragraph.push(line.text);
  }
  push();
  return result;
}
export async function importPdfReport(
  bytes: Uint8Array,
  onProgress?: (n: number, total: number) => void,
) {
  const pdf = await openPdf(bytes),
    { OPS, Util } = await import("pdfjs-dist");
  const sections: ImportedSection[] = definitions.map(([id, title, chapter]) => ({
    id,
    title,
    ...(chapter ? { chapter } : {}),
    ...(["dedication", "nomenclature", "appendices"].includes(id) ? { optional: true } : {}),
    blocks: [],
  }));
  const warnings: string[] = [];
  let current = "introduction",
    images = 0,
    tables = 0,
    textPages = 0;
  const skippedIndexes: number[] = [];
  const scannedPages: number[] = [];
  try {
    for (let number = 1; number <= pdf.numPages; number++) {
      onProgress?.(number, pdf.numPages);
      if (number === 1) continue;
      const page = await pdf.getPage(number),
        viewport = page.getViewport({ scale: 1 }),
        content = await page.getTextContent();
      const all = linesFromText(content.items, viewport);
      const start = all
        .slice(0, 5)
        .map((l) => l.text)
        .join(" ");
      if (
        /^(?:\s*\d+\s+)?(?:table of contents|contents|list of figures|list of tables)\b/i.test(
          start,
        ) ||
        all.filter((l) => /(?:\.\s*){3,}(?:\d+|[ivxlcdm]+)\s*$/i.test(l.text)).length >
          all.length * 0.25
      ) {
        skippedIndexes.push(number);
        continue;
      }
      if (!all.length) scannedPages.push(number);
      else textPages++;
      let relevant = all.filter(
        (l) =>
          l.y > viewport.height * 0.025 &&
          l.y < viewport.height * 0.96 &&
          !/^(?:[ivxlcdm]+|\d+)$/i.test(l.text),
      );
      const firstHeading = relevant.slice(0, 8).find((l) => sectionForHeading(l.text));
      if (firstHeading) current = sectionForHeading(firstHeading.text)!;
      const target = sections.find((s) => s.id === current)!;
      // Keep every extracted body line. The university cover and indexes are rebuilt by the original editor.
      relevant = relevant.filter((l) => !(firstHeading === l));
      const blocks = textBlocks(relevant, number);
      target.blocks.push(...blocks);
      tables += blocks.filter((b) => b.kind === "table").length;
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width * 1.5);
      canvas.height = Math.ceil(viewport.height * 1.5);
      const context = canvas.getContext("2d");
      if (!context) throw Error("Image extraction is unavailable.");
      await page.render({
        canvas,
        canvasContext: context,
        viewport: page.getViewport({ scale: 1.5 }),
      }).promise;
      const ops = await page.getOperatorList();
      let matrix = [1, 0, 0, 1, 0, 0];
      const stack: number[][] = [];
      const seen = new Set<string>();
      for (let index = 0; index < ops.fnArray.length; index++) {
        const op = ops.fnArray[index],
          args = ops.argsArray[index];
        if (op === OPS.save) stack.push([...matrix]);
        else if (op === OPS.restore) matrix = stack.pop() ?? [1, 0, 0, 1, 0, 0];
        else if (op === OPS.transform) matrix = Util.transform(matrix, args);
        else if (op === OPS.paintImageXObject || op === OPS.paintInlineImageXObject) {
          const points = [
            [0, 0],
            [1, 0],
            [0, 1],
            [1, 1],
          ].map((p) =>
            viewport.convertToViewportPoint(
              matrix[0]! * p[0]! + matrix[2]! * p[1]! + matrix[4]!,
              matrix[1]! * p[0]! + matrix[3]! * p[1]! + matrix[5]!,
            ),
          );
          const x = Math.max(0, Math.min(...points.map((p) => p[0]))),
            y = Math.max(0, Math.min(...points.map((p) => p[1]))),
            width = Math.min(viewport.width - x, Math.max(...points.map((p) => p[0])) - x),
            height = Math.min(viewport.height - y, Math.max(...points.map((p) => p[1])) - y);
          if (
            width < 50 ||
            height < 35 ||
            y < viewport.height * 0.09 ||
            y + height > viewport.height * 0.96 ||
            (width > viewport.width * 0.85 && height > viewport.height * 0.8)
          )
            continue;
          const key = [x, y, width, height].map(Math.round).join(",");
          if (seen.has(key)) continue;
          seen.add(key);
          const crop = document.createElement("canvas");
          crop.width = Math.max(1, Math.round(width * 1.5));
          crop.height = Math.max(1, Math.round(height * 1.5));
          crop
            .getContext("2d")!
            .drawImage(
              canvas,
              x * 1.5,
              y * 1.5,
              width * 1.5,
              height * 1.5,
              0,
              0,
              crop.width,
              crop.height,
            );
          const caption =
            relevant.find(
              (l) =>
                /^fig(?:ure)?[.\s]*\d/i.test(l.text) &&
                l.y >= y + height - 10 &&
                l.y < y + height + 65,
            )?.text ?? "Imported visual · source page " + number;
          target.blocks.push({
            id: crypto.randomUUID(),
            kind: "image",
            text: caption,
            url: crop.toDataURL("image/jpeg", 0.9),
            size: "large",
            sourcePage: number,
          });
          images++;
          crop.width = crop.height = 0;
        }
      }
      canvas.width = canvas.height = 0;
    }
    if (!textPages)
      throw Error(
        "No editable body text was found. This PDF needs OCR before it can be converted.",
      );
    warnings.push(
      "Review section placement, reading order, mathematical notation and table cells. Complex vector drawings may require adding an image from the original PDF.",
    );
    if (scannedPages.length)
      warnings.push("Image-only pages requiring manual transfer: " + scannedPages.join(", "));
    return { sections, pages: pdf.numPages, images, tables, textPages, skippedIndexes, warnings };
  } finally {
    await pdf.dispose();
  }
}
