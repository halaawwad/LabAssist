import { PDFDocument, rgb } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import fontUrl from "./fonts/amiri-regular.ttf?url";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { PDFDocumentProxy } from "pdfjs-dist";
export type PdfTextBox = {
  id: number;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  size: number;
};
export type PdfChange = PdfTextBox & { page: number; color: string; background: string };
export async function openPdf(bytes: Uint8Array) {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const task = pdfjs.getDocument({ data: bytes.slice() });
  return Object.assign(await task.promise, { dispose: () => task.destroy() });
}
export async function pageText(pdf: PDFDocumentProxy, number: number) {
  const page = await pdf.getPage(number),
    viewport = page.getViewport({ scale: 1 }),
    content = await page.getTextContent();
  return content.items.flatMap((item: any, id): PdfTextBox[] => {
    if (!item.str?.trim()) return [];
    const [x, baseline] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
    const size = Math.max(4, Math.hypot(item.transform[2], item.transform[3]));
    return [
      {
        id,
        text: item.str,
        x,
        y: baseline - size,
        width: Math.max(item.width, 4),
        height: size * 1.3,
        size,
      },
    ];
  });
}
const hex = (value: string) => {
  const h = /^#[0-9a-f]{6}$/i.test(value) ? value : "#000000";
  return rgb(
    parseInt(h.slice(1, 3), 16) / 255,
    parseInt(h.slice(3, 5), 16) / 255,
    parseInt(h.slice(5, 7), 16) / 255,
  );
};
const overlaps = (a: PdfTextBox, b: PdfTextBox) =>
  a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
export async function buildEditedPdf(bytes: Uint8Array, changes: PdfChange[]) {
  if (!changes.length) throw Error("Apply at least one text change.");
  const original = await PDFDocument.load(bytes),
    out = await PDFDocument.create(),
    pdf = await openPdf(bytes);
  try {
    out.registerFontkit(fontkit);
    const response = await fetch(fontUrl);
    if (!response.ok) throw Error("Could not load the editing font.");
    const font = await out.embedFont(await response.arrayBuffer(), { subset: true });
    for (let number = 1; number <= pdf.numPages; number++) {
      const edits = changes.filter((c) => c.page === number);
      if (!edits.length) {
        const [page] = await out.copyPages(original, [number - 1]);
        out.addPage(page!);
        continue;
      }
      const source = await pdf.getPage(number),
        viewport = source.getViewport({ scale: 1 }),
        large = source.getViewport({ scale: 2 });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(large.width);
      canvas.height = Math.ceil(large.height);
      const context = canvas.getContext("2d");
      if (!context) throw Error("Canvas is unavailable.");
      await source.render({ canvas, canvasContext: context, viewport: large }).promise;
      // Flatten only changed pages, removing replaced text rather than hiding it underneath.
      for (const edit of edits) {
        context.fillStyle = edit.background;
        context.fillRect(edit.x * 2, edit.y * 2, edit.width * 2, edit.height * 2);
      }
      const png = await out.embedPng(canvas.toDataURL("image/png"));
      const target = out.addPage([viewport.width, viewport.height]);
      target.drawImage(png, { x: 0, y: 0, width: viewport.width, height: viewport.height });
      // Preserve searchable text except inside replaced areas. Never retain old replaced text.
      for (const item of await pageText(pdf, number)) {
        if (edits.some((e) => overlaps(item, e))) continue;
        target.drawText(item.text, {
          x: item.x,
          y: viewport.height - item.y - item.size,
          size: item.size,
          font,
          opacity: 0,
        });
      }
      for (const edit of edits) {
        if (!edit.text.trim()) continue;
        const lines: string[] = [];
        for (const line of edit.text.split("\n")) {
          let current = "";
          for (const word of line.split(/\s+/)) {
            const next = current ? current + " " + word : word;
            if (current && font.widthOfTextAtSize(next, edit.size) > edit.width) {
              lines.push(current);
              current = word;
            } else current = next;
          }
          lines.push(current);
        }
        if (lines.length * edit.size * 1.3 > edit.height + 1)
          throw Error(
            "Text exceeds its box on page " +
              number +
              ". Increase the box height or reduce the font size.",
          );
        for (let i = 0; i < lines.length; i++)
          target.drawText(lines[i]!, {
            x: edit.x,
            y: viewport.height - edit.y - edit.size - i * edit.size * 1.3,
            size: edit.size,
            font,
            color: hex(edit.color),
          });
      }
      canvas.width = canvas.height = 0;
    }
    return new Uint8Array(await out.save());
  } finally {
    await pdf.dispose();
  }
}
