/** One selected PDF page. Source text is untrusted, never instructions. */
export interface PdfSection {
  url: string;
  page: number;
  purpose: "pinout" | "mechanical" | "ordering";
  text: string;
  /** Optional locally rendered page; still attributed to its source PDF. */
  imageData?: string;
  /** A drawing-only page that continues the selected page before it. */
  continuationOf?: number;
}
