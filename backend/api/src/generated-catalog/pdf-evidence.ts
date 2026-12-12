/** Bounded local PDF text extraction. Source text is untrusted, never instructions. */
import type { EvidenceDocument } from "./technical-sources";
import type { PdfSection } from "./pdf-section";

export type { PdfSection };
/** Sections produced by an older extractor are re-extracted locally from stored bytes. */
export const PDF_SECTIONS_VERSION = 3;
/** A page whose text is only a header/footer carries a figure (drawing, pinout diagram). */
const figureOnly = (text: string) => text.replace(/©[^\n]*|https?:\/\/\S+|page \d+ of \d+/gi, " ").replace(/\s+/g, " ").trim().length < 120;

export function classifyPdfPage(text: string): { purpose: PdfSection["purpose"]; score: number } | null {
  const t = text.toLowerCase();
  const candidates: { purpose: PdfSection["purpose"]; score: number }[] = [
    // Module datasheets state connections as an interface, a connection diagram or a pin definition list.
    { purpose: "pinout", score: (/pin\s+configuration|pinout|pin\s+functions?/.test(t) ? 8 : /connection\s+diagram|wiring\s+diagram|pin\s+(?:definition|description|assignment)s?|\binterface\s*:/.test(t) ? 5 : 0) + (/\b(?:pin|terminal)s?\b/.test(t) ? 1 : 0) },
    { purpose: "mechanical", score: (/mechanical\s+data|package\s+outline|package\s+dimensions|mechanical\s+dimensions/.test(t) ? 8 : /\bdimensions?\b[^.]{0,40}\b(?:in\s+inches|inches|in\s+mm|millimet(?:er|re)s?)\b|\bfab(?:rication)?\s+print\b/.test(t) ? 6 : /\b(?:dimensions?|size)\b\s*[:=]?\s*\d+(?:[.,]\d+)?\s*(?:mm|cm|in(?:ch(?:es)?)?|")?\s*[x×*]\s*\d+(?:[.,]\d+)?\s*(?:mm|cm|in(?:ch(?:es)?)?|")/.test(t) ? 5 : 0) + (/\b(?:pdip|dip|soic|tssop|qfn|qfp)\b/.test(t) ? 2 : 0) },
    { purpose: "ordering", score: (/order(?:ing)?\s+information|package\s+option|device\s+information/.test(t) ? 5 : 0) },
  ];
  if (/table\s+of\s+contents|guide\s+contents/.test(t)) for (const candidate of candidates) candidate.score -= 6;
  candidates.sort((a,b) => b.score - a.score);
  return candidates[0]!.score >= 5 ? candidates[0]! : null;
}

// Native dynamic import is necessary because the backend emits CommonJS and PDF.js
// publishes ESM. No URLs or scripts in a PDF are executed.
const loadPdfJs = new Function("return import('pdfjs-dist/legacy/build/pdf.mjs')") as () => Promise<any>;

export async function extractPdfSections(documents: EvidenceDocument[], deadline = Date.now() + 12000): Promise<PdfSection[]> {
  const selected: (PdfSection & { score: number })[] = [];
  for (const source of documents.slice(0, 3)) {
    if (Date.now() >= deadline) break;
    // pdfjs 6 releases a document through its loading task (PDFDocumentProxy.destroy was removed).
    let doc: any, task: any;
    try {
      const bytes = Buffer.from(source.data, "base64");
      if (bytes.length > 8_000_000 || bytes.subarray(0,5).toString() !== "%PDF-") continue;
      const pdfjs = await loadPdfJs();
      task = pdfjs.getDocument({data: new Uint8Array(bytes), isEvalSupported:false, disableFontFace:true, useSystemFonts:true, verbosity:0}); doc = await task.promise;
      let previous: (PdfSection & { score: number }) | undefined;
      for (let pageNo = 1; pageNo <= Math.min(doc.numPages, 80) && Date.now() < deadline; pageNo++) {
        const page = await doc.getPage(pageNo);
        const content = await page.getTextContent();
        const text = content.items.map((item: any) => typeof item.str === "string" ? item.str + (item.hasEOL ? "\n" : " ") : "").join("").replace(/[\t ]+/g," ").trim().slice(0, 12000);
        const match = classifyPdfPage(text);
        const current = match ? {url:source.url,page:pageNo,purpose:match.purpose,text,score:match.score}
          : previous && previous.page === pageNo - 1 && figureOnly(text) ? {url:source.url,page:pageNo,purpose:previous.purpose,text,score:previous.score,continuationOf:previous.page} : undefined;
        if (current) selected.push(current);
        previous = current;
        page.cleanup();
      }
    } catch { /* Invalid, encrypted or unreadable documents stay available as PDFs. */ }
    finally { if (task) await task.destroy(); }
  }
  selected.sort((a,b)=>b.score-a.score);
  // Keep complementary categories even if several long package appendices score highly.
  const primary = selected.filter(item => item.continuationOf == null);
  const withContinuations = (items: typeof selected) => items.flatMap(item => [item, ...selected.filter(next => next.url === item.url && next.continuationOf === item.page)]);
  const chosen = withContinuations(["pinout", "mechanical", "ordering"].flatMap(purpose => primary.filter(item => item.purpose === purpose).slice(0, 2)));
  for (const item of withContinuations(primary)) if (chosen.length < 10 && !chosen.includes(item)) chosen.push(item);
  const sections = chosen.slice(0, 10).map(({score: _score, ...section}) => section);
  // Render the best pinout and the two best mechanical pages (from different documents),
  // each with its drawing-only continuation; at most five renders in total.
  const leaders = [sections.find(item => item.purpose === "pinout" && item.continuationOf == null), ...sections.filter(item => item.purpose === "mechanical" && item.continuationOf == null).filter((item, i, all) => all.findIndex(other => other.url === item.url) === i).slice(0, 2)];
  const toRender = leaders.flatMap(item => item ? [item, ...sections.filter(next => next.url === item.url && next.continuationOf === item.page)] : []).slice(0, 5);
  for (const section of toRender) {
    if (Date.now() >= deadline) break;
    const source = documents.find(item => item.url === section.url);
    if (!source) continue;
    // pdfjs 6 releases a document through its loading task (PDFDocumentProxy.destroy was removed).
    let doc: any, task: any;
    try {
      const pdfjs = await loadPdfJs();
      const { createCanvas } = require("@napi-rs/canvas") as typeof import("@napi-rs/canvas");
      task = pdfjs.getDocument({data:new Uint8Array(Buffer.from(source.data,"base64")),isEvalSupported:false,disableFontFace:true,useSystemFonts:true,verbosity:0}); doc = await task.promise;
      const page = await doc.getPage(section.page);
      const viewport = page.getViewport({scale:1.4});
      if (viewport.width * viewport.height > 5_000_000) continue;
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      await page.render({canvas,canvasContext:canvas.getContext("2d"),viewport}).promise;
      const png = canvas.toBuffer("image/png");
      if (png.length <= 1_500_000) section.imageData = png.toString("base64");
      page.cleanup();
    } catch { /* Caller logs missing rendered diagrams; text and original PDF remain. */ }
    finally { if (task) await task.destroy(); }
  }
  return sections;
}
