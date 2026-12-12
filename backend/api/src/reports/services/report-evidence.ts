import { FINAL_RUBRIC } from "../rubrics/university-2025";
export const EVIDENCE_PIPELINE = "report-evidence-grounded-v8";
export type Chunk = {
  id: string;
  text: string;
  page?: number;
  section?: string;
  offset: number;
  indexPage?: boolean;
  sectionStart?: boolean;
};
export type StructuralCheck = {
  id: string;
  status: "detected" | "warning" | "needs_manual_check";
  message: string;
  pages: number[];
};
const aliases: Record<string, string> = {
  cover:
    "university faculty department prepared supervisor bachelor جامعة كلية قسم إعداد مشرف بكالوريوس",
  acknowledgment: "acknowledgment acknowledgement acknowledgements thanks شكر تقدير",
  disclaimer: "disclaimer liability responsibility إخلاء مسؤولية المسؤولية",
  contents: "table of contents فهرس المحتويات",
  figures: "list of figures figure caption الأشكال شكل",
  tables: "list of tables table caption الجداول جدول",
  abbreviations: "abbreviations acronyms اختصارات رموز",
  abstract: "abstract summary ملخص خلاصة",
  introduction: "introduction objectives significance organization مقدمة أهداف",
  background: "background previous related literature theoretical أعمال سابقة خلفية نظرية",
  methodology:
    "methodology methods materials apparatus procedures implementation منهجية مواد إجراءات تنفيذ",
  standards: "standards codes specification IEEE ISO IEC معايير مواصفات",
  constraints:
    "constraints trade offs economic environmental safety sustainability limitations قيود سلامة تكلفة",
  results:
    "results analysis measured measurements uncertainty accuracy experiment نتائج قياسات تحليل تجارب",
  discussion: "discussion interpretation comparison limitations contribution مناقشة مقارنة حدود",
  conclusions: "conclusion conclusions recommendations future work استنتاجات توصيات مستقبلية خاتمة",
  references: "references bibliography citation مراجع مصادر",
};
const criterionNames: Record<string, string> = {
  cover: "الغلاف",
  acknowledgment: "الشكر والتقدير",
  disclaimer: "إخلاء المسؤولية",
  contents: "فهرس المحتويات",
  figures: "فهرس الأشكال",
  tables: "فهرس الجداول",
  abbreviations: "الاختصارات",
  abstract: "الملخص",
  introduction: "المقدمة",
  background: "الخلفية النظرية",
  methodology: "المنهجية",
  standards: "المعايير الهندسية",
  constraints: "قيود التصميم",
  results: "النتائج",
  discussion: "المناقشة",
  conclusions: "الاستنتاجات",
  references: "المراجع",
};
const stopWords = new Set(
  "the and or of to in a an is are be for with from by as at on no not only may must where when this that it its و في من على إلى عن أو لا هذا هذه مع التي الذي".split(
    " ",
  ),
);
export function tokens(text: string): string[] {
  return (
    text
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[\u064b-\u065f\u0670]/g, "")
      .match(/[\p{L}\p{N}]+/gu) ?? []
  ).filter((t) => t.length > 1 && !stopWords.has(t));
}
export function sectionHeading(text: string): string | undefined {
  if (/(?:\.\s*){3,}/.test(text.trim().split("\n")[0] ?? "")) return undefined;
  const first = text
    .trim()
    .slice(0, 250)
    .replace(/^(?:[ivxlcdm]+|\d+)\s+/i, "")
    .replace(/^chapter\s+\d+\s*[.:—–-]?\s*/i, "");
  const names: [string, RegExp][] = [
    ["contents", /^(?:table of contents|contents|فهرس المحتويات)\b/i],
    ["figures", /^(?:list of figures|قائمة الأشكال)/i],
    ["tables", /^(?:list of tables|قائمة الجداول)/i],
    ["acknowledgment", /^acknowledg|^شكر/i],
    ["disclaimer", /^disclaimer|^إخلاء المسؤولية/i],
    ["abbreviations", /^(?:list of )?abbreviations|^اختصارات/i],
    ["abstract", /^abstract\b|^ملخص/i],
    ["introduction", /^introduction\b|^مقدمة/i],
    [
      "background",
      /^(?:theoretical background|background and|related work|literature review)|^الخلفية النظرية/i,
    ],
    [
      "methodology",
      /^(?:methodology|materials and methods|system design and implementation)|^المنهجية/i,
    ],
    ["results", /^results(?: and analysis)?\b|^النتائج/i],
    ["discussion", /^discussion\b|^المناقشة/i],
    ["conclusions", /^(?:conclusions?|future work)\b|^الاستنتاجات/i],
    ["references", /^(?:references|bibliography)\b|^المراجع/i],
  ];
  return names.find(([, pattern]) => pattern.test(first))?.[0];
}
export function evidenceMatchesCriterion(
  id: string,
  quote: string,
  context: string,
  positive = true,
): boolean {
  if (
    positive &&
    ["background", "introduction", "methodology", "discussion", "conclusions"].includes(id) &&
    quote.trim().length < 60
  )
    return false;
  if (!["contents", "figures", "tables"].includes(id) && /(?:\.\s*){5,}/.test(context))
    return false;
  if (
    id === "standards" &&
    /^(?:\[Page \d+\]\s*)?(?:REFERENCES|Bibliography)/i.test(context.trim())
  )
    return false;
  if (id === "standards")
    return /(?:ISO|IEC|IEEE|ASTM|EN)\s*[-:]?\s*\d|standards?|specifications?|معايير|مواصفات/i.test(
      quote,
    );
  if (id === "constraints")
    return /constraint|trade[ -]?off|limitation|limited|budget|cost|safety|قيود|تكلفة|محدود|مفاضلة/i.test(
      quote,
    );
  if (id === "results")
    return /\b\d+(?:\.\d+)?\s*(?:%|cm|mm|ms|seconds?|volts?|amps?)|measured|observed|accuracy|successfully|was able|detected|responded|increased|reduced|failed|worked|نتائج القياس|نجح|تمكن|دقة|لوحظ/i.test(
      quote,
    );
  if (id === "figures") return /figure|شكل|أشكال/i.test(quote);
  if (id === "tables") return /table|جدول|جداول/i.test(quote);
  return true;
}
export function chunkReport(text: string, size = 1100, overlap = 180): Chunk[] {
  if (size < 200 || overlap < 0 || overlap >= size) throw Error("Invalid chunk settings");
  const markers = [...text.matchAll(/\[(Page|Slide) (\d+)\]|\[Section ([^\]]+)\]/g)];
  const units: {
    text: string;
    page: number | undefined;
    section: string | undefined;
    offset: number;
  }[] = markers.length
    ? markers.map((m, i) => ({
        text: text.slice(m.index! + m[0].length, markers[i + 1]?.index ?? text.length),
        page: m[2] ? Number(m[2]) : undefined,
        section: m[3],
        offset: m.index! + m[0].length,
      }))
    : [{ text, page: undefined, section: undefined, offset: 0 }];
  const chunks: Chunk[] = [];
  let activeSection: string | undefined;
  let previousPage: number | undefined;
  for (const unit of units) {
    const declared = unit.section;
    const heading = sectionHeading(unit.text);
    if (unit.page !== undefined) {
      if (previousPage !== undefined && unit.page !== previousPage + 1) activeSection = undefined;
      if (heading) activeSection = heading;
      unit.section = activeSection;
      previousPage = unit.page;
    }
    let start = 0;
    while (start < unit.text.length) {
      const hardEnd = Math.min(unit.text.length, start + size);
      let end = hardEnd;
      if (hardEnd < unit.text.length && /\S/.test(unit.text[hardEnd])) {
        const boundary = unit.text.slice(start, hardEnd).search(/\s+\S*$/);
        if (boundary > size / 2) end = start + boundary;
      }
      const value = unit.text.slice(start, end);
      if (value.trim())
        chunks.push({
          id: `chunk-${chunks.length}`,
          text: value,
          page: unit.page,
          section: unit.section,
          offset: unit.offset + start,
          sectionStart: start === 0 && !!(declared || heading),
          indexPage:
            ["contents", "figures", "tables"].includes(unit.section ?? "") ||
            /^(?:table of contents|list of figures|list of tables|فهرس المحتويات|قائمة الأشكال|قائمة الجداول)/i.test(
              unit.text.trim(),
            ),
        });
      if (end >= unit.text.length) break;
      let next = Math.max(start + 1, end - overlap);
      while (next < end && next > 0 && /\S/.test(unit.text[next - 1])) next++;
      start = next;
    }
  }
  return chunks;
}
function isIndex(chunk: Chunk) {
  return (
    chunk.indexPage ||
    /^(?:\s*\d+\s*)?(?:table of contents|list of figures|list of tables|فهرس المحتويات|قائمة الأشكال|قائمة الجداول)/i.test(
      chunk.text.trim(),
    )
  );
}
export function retrieveEvidence(
  text: string,
  rubric: readonly (readonly [string, string])[] = FINAL_RUBRIC,
  budget = 28000,
) {
  const chunks = chunkReport(text),
    terms = chunks.map((c) => tokens(c.text));
  const frequencies = terms.map((ts) => {
    const m = new Map<string, number>();
    ts.forEach((t) => m.set(t, (m.get(t) ?? 0) + 1));
    return m;
  });
  const df = new Map<string, number>();
  frequencies.forEach((m) => m.forEach((_, t) => df.set(t, (df.get(t) ?? 0) + 1)));
  const avg = terms.reduce((n, t) => n + t.length, 0) / Math.max(1, chunks.length);
  const selections: { criterionId: string; chunkIds: string[] }[] = [],
    rankings: { c: Chunk; score: number }[][] = [],
    picked = new Map<string, Chunk>();
  let used = 0;
  const render = (c: Chunk) =>
    `${c.page ? `[Page ${c.page}]` : c.section ? `[Section ${c.section}]` : "[Section document]"} ${c.text}`;
  const add = (c: Chunk) => {
    const length = render(c).length + 1;
    if (!picked.has(c.id) && used + length <= budget) {
      picked.set(c.id, c);
      used += length;
    }
    return picked.has(c.id);
  };
  if (chunks[0]) add(chunks[0]);
  for (const [id, requirement] of rubric) {
    const query = [...new Set(tokens(`${id} ${aliases[id] ?? ""} ${requirement}`))];
    const ranked = chunks
      .map((c, i) => {
        let score = 0;
        for (const t of query) {
          const tf = frequencies[i].get(t) ?? 0;
          if (!tf) continue;
          const inverse = Math.log(
            1 + (chunks.length - (df.get(t) ?? 0) + 0.5) / ((df.get(t) ?? 0) + 0.5),
          );
          score +=
            (inverse * tf * 2.2) /
            (tf + 1.2 * (0.25 + (0.75 * terms[i].length) / Math.max(1, avg)));
        }
        if (c.section === id) score += 20;
        if (id === "standards" && c.section === "references") score = 0;
        if (
          id === "constraints" &&
          /(?:^|\n)\s*(?:\d+(?:\.\d+)*\s+)?(?:design |engineering )?constraints\b/i.test(c.text)
        )
          score += 25;
        if (isIndex(c) && !["contents", "figures", "tables"].includes(id)) score = 0;
        return { c, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || a.c.offset - b.c.offset);
    rankings.push(ranked);
    const ids: string[] = [];
    for (const { c } of ranked) {
      if (add(c)) {
        ids.push(c.id);
        break;
      }
    }
    selections.push({ criterionId: id, chunkIds: ids });
  }
  // Fair first pass: later rubric criteria must not starve behind early criteria.
  selections.forEach((selection, i) => {
    for (const { c } of rankings[i]) {
      if (selection.chunkIds.length >= 2) break;
      if (!selection.chunkIds.includes(c.id) && add(c)) selection.chunkIds.push(c.id);
    }
  });
  const selected = [...picked.values()].sort((a, b) => a.offset - b.offset);
  return {
    text: selected.map(render).join("\n"),
    manifest: {
      engine: EVIDENCE_PIPELINE,
      method: "BM25",
      parameters: { k1: 1.2, b: 0.75, chunkCharacters: 1100, overlapCharacters: 180 },
      totalChunks: chunks.length,
      selectedChunks: selected.length,
      sourceCharacters: text.length,
      selectedCharacters: selected.reduce((n, c) => n + c.text.length, 0),
      selections,
      chunks: selected.map(({ text: _text, ...c }) => c),
      truncated: selected.length < chunks.length,
    },
  };
}
/** Structural presence is not academic compliance. Unknown absence stays unknown. */
export function structuralChecks(text: string): StructuralCheck[] {
  const chunks = chunkReport(text),
    checks: StructuralCheck[] = [];
  for (const [id] of FINAL_RUBRIC) {
    const found = chunks.filter(
      (c) =>
        (c.section === id && c.sectionStart) ||
        (id === "cover" && c.page === 1 && c.offset === chunks[0]?.offset) ||
        (id === "constraints" &&
          /(?:^|\n)\s*\d+(?:\.\d+)*\s+(?:design |engineering )?constraints\b/i.test(c.text)),
    );
    checks.push({
      id: `section:${id}`,
      status: found.length ? "detected" : "needs_manual_check",
      message: `${criterionNames[id] ?? id}: ${found.length ? "عُثر على مؤشر للقسم؛ وجود العنوان لا يثبت اكتمال المحتوى." : "لم يُثبت القسم بالنص المستخرج؛ راجعي الأصل ولا يُعد ذلك نقصًا مؤكدًا."}`,
      pages: [...new Set(found.flatMap((c) => (c.page ? [c.page] : [])))],
    });
  }
  const pages = text.split(/(?=\[Page \d+\])/).filter((p) => /\[Page \d+\]/.test(p));
  const sparse = pages.filter((p) => p.replace(/\[Page \d+\]/g, "").trim().length < 30);
  checks.push({
    id: "text-extraction",
    status: sparse.length
      ? "warning"
      : text.trim().length >= 30
        ? "detected"
        : "needs_manual_check",
    message: sparse.length
      ? "صفحات قليلة النص؛ قد تكون صورًا أو صفحات فارغة. لا يوجد OCR في هذا المسار."
      : "فحص توفر النص فقط؛ لا يثبت استخراج جميع الصور والجداول.",
    pages: sparse.map((p) => Number(p.match(/\[Page (\d+)\]/)![1])),
  });
  checks.push({
    id: "pagination-and-index",
    status: "needs_manual_check",
    message:
      "أرقام صفحات PDF ليست الترقيم المطبوع؛ مطابقة الفهرس والترقيم الروماني والعربي تحتاج دليل تخطيط.",
    pages: [],
  });
  checks.push({
    id: "figures-and-tables",
    status: "needs_manual_check",
    message: "وجود كلمات Figure أو Table لا يثبت صحة الصور والجداول أو مطابقة فهارسها.",
    pages: [],
  });
  return checks;
}
export type LayoutPage = {
  page: number;
  width: number;
  height: number;
  textItems: { text: string; x: number; y: number; width: number; height: number }[];
};
export function checkLayout(pages: LayoutPage[]): StructuralCheck[] {
  const a4 = pages.filter(
    (p) =>
      Math.abs(Math.min(p.width, p.height) - 595.28) > 9 ||
      Math.abs(Math.max(p.width, p.height) - 841.89) > 9,
  );
  const overflow = pages.filter((p) =>
    p.textItems.some(
      (t) =>
        t.text.trim() &&
        (t.x < -2 || t.y < -2 || t.x + t.width > p.width + 2 || t.y + t.height > p.height + 2),
    ),
  );
  return [
    {
      id: "pdf-page-size",
      status: a4.length ? "warning" : pages.length ? "detected" : "needs_manual_check",
      message: "فحص أبعاد A4 بهامش سماح؛ لا يتحقق من جودة التصميم.",
      pages: a4.map((p) => p.page),
    },
    {
      id: "pdf-page-boundaries",
      status: overflow.length ? "warning" : pages.length ? "detected" : "needs_manual_check",
      message: "فحص حدود النص المستخرج؛ لا يكشف تداخل النص مع صور الهيدر والفوتر.",
      pages: overflow.map((p) => p.page),
    },
  ];
}
