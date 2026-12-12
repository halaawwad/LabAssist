import type { DocumentReviewFinding } from "../contracts/learning-hub";

type Block = { id: string; kind: string; text: string; rows?: string[][] | undefined };
type Section = { id: string; title: string; blocks: Block[] };
type TextObject = { id: string; kind: string; text?: string | undefined; hidden?: boolean | undefined };

/** Only identify a paragraph when its exact quote occurs once in one paragraph. */
export type ReportFindingLocation = { sectionId: string; sectionTitle: string; blockId?: string; paragraph?: number; offset?: number; quote?: string };
export function resolveReportFinding(finding: DocumentReviewFinding, sections: Section[]): ReportFindingLocation | null {
  if (finding.sectionId === "cover") return { sectionId: "cover", sectionTitle: "Cover" };
  const section = sections.find((item) => item.id === finding.sectionId);
  if (!section) return null;
  const quote = finding.quote;
  if (!quote) return { sectionId: section.id, sectionTitle: section.title };
  const matches = section.blocks.filter((block) => block.kind === "paragraph" && block.text.includes(quote));
  if (matches.length !== 1) return { sectionId: section.id, sectionTitle: section.title };
  const block = matches[0]!;
  if (section.blocks.some((item) => (item !== block && item.text.includes(quote)) || item.rows?.some((row) => row.some((cell) => cell.includes(quote))))) return { sectionId: section.id, sectionTitle: section.title };
  const offset = block.text.indexOf(quote);
  if (block.text.indexOf(quote, offset + 1) !== -1) return { sectionId: section.id, sectionTitle: section.title };
  const paragraph = section.blocks.filter((item) => item.kind === "paragraph").findIndex((item) => item.id === block.id) + 1;
  return { sectionId: section.id, sectionTitle: section.title, blockId: block.id, paragraph, offset, quote };
}

/** A stale slide index may point to a different slide after reordering. */
export function resolveSlideFinding(finding: DocumentReviewFinding, slides: { title?: string }[], stale: boolean, objects: TextObject[] = []) {
  if (stale || !finding.slideNumber || finding.slideNumber < 1 || finding.slideNumber > slides.length) return null;
  const index = finding.slideNumber - 1;
  const title = slides[index]?.title ?? "";
  if (finding.sectionTitle && finding.sectionTitle !== title && finding.sectionTitle !== `Slide ${finding.slideNumber}`) return null;
  const matches = finding.quote ? objects.filter((object) => object.kind === "text" && !object.hidden && object.text?.includes(finding.quote)) : [];
  const object = matches.length === 1 ? matches[0] : undefined;
  const position = object?.text?.indexOf(finding.quote) ?? -1;
  return { index, title, objectId: object && position >= 0 && object.text?.indexOf(finding.quote, position + 1) === -1 ? object.id : undefined };
}
