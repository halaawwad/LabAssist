import type {
  DocumentReview,
  DocumentReviewCategory,
  DocumentReviewFinding,
  DocumentReviewInput,
  DocumentReviewKind,
  DocumentReviewState,
  ReviewSlideScene,
} from "../contracts/learning-hub";
import type { LearningRequest } from "./client";

/**
 * Sprint 8 Batch 5: reviewer-only AI feedback for the existing report and presentation editors (web and mobile).
 * The client only reads feedback; it never applies anything to the document.
 */
export function documentReviewApi(request: LearningRequest, projectId: string, kind: DocumentReviewKind) {
  const base = `/projects/${encodeURIComponent(projectId)}/report-workspaces/${kind}/ai-review`;
  return {
    state: () => request<DocumentReviewState>(base),
    run: (input: DocumentReviewInput) => request<DocumentReview>(base, "POST", input),
  };
}

type Pair = readonly [en: string, ar: string];
export const REVIEW_CATEGORY: Record<DocumentReviewCategory, Pair> = {
  TECHNICAL: ["Technical accuracy", "الدقة التقنية"],
  SCIENTIFIC: ["Scientific accuracy", "الدقة العلمية"],
  CONTRADICTION: ["Contradiction", "تناقض"],
  MISSING_INFORMATION: ["Missing information", "معلومات ناقصة"],
  WEAK_EXPLANATION: ["Weak explanation", "شرح ضعيف"],
  LANGUAGE: ["Language", "اللغة"],
  ORGANIZATION: ["Organization", "التنظيم"],
  PROJECT_ALIGNMENT: ["Project alignment", "التوافق مع المشروع"],
  CLARITY: ["Clarity", "الوضوح"],
  VISUAL_DESIGN: ["Visual design", "التصميم البصري"],
};
export const REVIEW_TEXT = {
  title: ["AI Review", "المراجعة الذكية"],
  intro: [
    "Feedback only. The reviewer points out problems in your saved draft; it never writes, rewrites or changes your work, and it is not a grade or your supervisor's assessment.",
    "ملاحظات فقط. يشير المراجع إلى المشكلات في المسودة المحفوظة؛ لا يكتب عملك أو يعيد صياغته أو يغيّره، وليس درجة ولا تقييم المشرف.",
  ],
  run: ["Review saved draft", "راجع المسودة المحفوظة"],
  rerun: ["Review again", "أعد المراجعة"],
  running: ["Reviewing…", "جارٍ المراجعة…"],
  noWorkspace: [
    "Reviewing with your project analysis, BOM and verified component data. Learning Hub plan context is added when your team uses a Learning Hub workspace.",
    "تتم المراجعة باستخدام تحليل المشروع وقائمة المواد وبيانات القطع الموثقة. يُضاف سياق خطة مركز التعلم عندما يستخدم فريقك مساحة في مركز التعلم.",
  ],
  unavailable: ["AI review is not available right now.", "المراجعة الذكية غير متاحة حاليًا."],
  unsaved: ["Save your draft first: only the saved version is reviewed.", "احفظ المسودة أولًا: تتم مراجعة النسخة المحفوظة فقط."],
  stale: ["The draft changed after this review. Review again to check the latest version.", "تغيّرت المسودة بعد هذه المراجعة. أعد المراجعة لفحص النسخة الأحدث."],
  empty: ["No issues were reported for the reviewed content.", "لم تُذكر مشكلات في المحتوى الذي تمت مراجعته."],
  none: ["No review yet.", "لا توجد مراجعة بعد."],
  verified: ["Verified", "موثّق"],
  uncertain: ["Needs checking", "يحتاج تحقق"],
  layout: ["Measured from slide layout", "مقاس من تخطيط الشريحة"],
  why: ["Why it matters", "ليش هالملاحظة مهمة؟"],
  how: ["What to do", "شو المطلوب منك؟"],
  sources: ["Project sources", "مصادر المشروع"],
  alignment: ["Project alignment", "توافق المشروع (Project alignment)"],
  section: ["Section", "القسم"],
  slide: ["Slide", "الشريحة"],
  deck: ["Whole deck", "العرض كاملًا"],
  coverage: ["Reviewed {r} of {t} parts; some content was too long to include.", "تمت مراجعة {r} من {t} أجزاء؛ بعض المحتوى أطول من أن يُضمَّن."],
  removed: ["{n} AI suggestion(s) were withheld because they rewrote content or went beyond reviewing.", "حُجبت {n} من اقتراحات الذكاء الاصطناعي لأنها أعادت كتابة المحتوى أو تجاوزت المراجعة."],
  findings: ["Findings", "الملاحظات"],
  feedback: ["Overall feedback", "الملاحظات العامة"],
  alignmentExplanation: ["Alignment explanation", "شرح التوافق"],
  summary: ["Review summary", "ملخص المراجعة"],
  quote: ["Original quote", "النص المقتبس"],
  issue: ["Issue", "الملاحظة"],
  created: ["Created at", "وقت المراجعة"],
  close: ["Close", "إغلاق"],
  show: ["Show AI review", "عرض المراجعة الذكية"],
  hide: ["Hide AI review", "إخفاء المراجعة الذكية"],
  by: ["Requested by {name}", "تم طلب المراجعة بواسطة {name}"],
} satisfies Record<string, Pair>;
export const ALIGNMENT: Record<DocumentReview["alignment"]["status"], Pair> = {
  ALIGNED: ["Aligned with your project", "متوافق مع مشروعكم"],
  PARTIAL: ["Partly aligned", "متوافق جزئيًا"],
  MISMATCH: ["Does not match your project", "لا يطابق مشروعكم"],
  UNCERTAIN: ["Could not be verified", "تعذر التحقق"],
};
export const reviewText = (key: keyof typeof REVIEW_TEXT, ar: boolean, vars: Record<string, string | number> = {}) =>
  REVIEW_TEXT[key][ar ? 1 : 0].replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ""));

/** Use the first strongly directional character, ignoring digits and punctuation. */
export function reviewDirection(text: string): "rtl" | "ltr" {
  const first = text.match(/\p{Letter}/u)?.[0];
  return first && /[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(first) ? "rtl" : "ltr";
}

/** Split LTR technical tokens from prose without changing the text. */
export function reviewTextParts(text: string): { text: string; isolate: boolean }[] {
  const token = /\b(?:\d+(?:[.,]\d+)?\s*(?:mV|kV|V|mA|A|kHz|MHz|Hz|W)\b|[A-Za-z][A-Za-z0-9_./+-]*|\d+(?:[.,]\d+)?)/g;
  const parts: { text: string; isolate: boolean }[] = [];
  let end = 0;
  for (const match of text.matchAll(token)) {
    const start = match.index;
    if (start > end) parts.push({ text: text.slice(end, start), isolate: false });
    parts.push({ text: match[0], isolate: true });
    end = start + match[0].length;
  }
  if (end < text.length) parts.push({ text: text.slice(end), isolate: false });
  return parts;
}

/** Keep long feedback readable while retaining its sentences and wording. */
export function reviewParagraphs(text: string): string[] {
  const sentences = text.split(/(?<=[.!؟])\s+(?=\S)/u);
  if (sentences.length < 4) return [text];
  const paragraphs: string[] = [];
  for (let i = 0; i < sentences.length; i += 2) paragraphs.push(sentences.slice(i, i + 2).join(" "));
  return paragraphs;
}

/** Where a finding points: report section or slide number. */
export function findingLocation(f: DocumentReviewFinding, ar: boolean) {
  if (f.slideNumber) return `${reviewText("slide", ar)} ${f.slideNumber}${f.sectionTitle ? ` · ${f.sectionTitle}` : ""}`;
  if (f.sectionTitle) return `${reviewText("section", ar)}: ${f.sectionTitle}`;
  return reviewText("deck", ar);
}
const SEVERITY_ORDER = { HIGH: 0, MEDIUM: 1, LOW: 2 } as const;
export const sortedFindings = (findings: DocumentReviewFinding[]) =>
  findings.slice().sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || (a.slideNumber ?? 0) - (b.slideNumber ?? 0));

/** The session client exposes only status codes; map them to review-specific guidance. */
export function reviewError(error: unknown, ar: boolean) {
  const status = (error as { status?: number } | null)?.status;
  if (status === 409) return reviewText("unsaved", ar);
  if (status === 400) return ar ? "لا يوجد محتوى محفوظ لمراجعته." : "There is no saved content to review.";
  if (status === 429)
    return ar ? "تم بلوغ حد استخدام الذكاء الاصطناعي أو الميزانية. حاول لاحقًا." : "The AI usage limit or budget was reached. Try again later.";
  if (status === 503)
    return ar ? "تعذر إكمال المراجعة (المزوّد غير متاح أو انتهت المهلة). لم يتغير شيء؛ حاول مجددًا." : "The review could not be completed (provider unavailable or timed out). Nothing was changed; try again.";
  if (status === 403 || status === 404) return ar ? "لا تملك صلاحية مراجعة هذا المستند." : "You cannot review this document.";
  if (status === 0) return ar ? "الاتصال غير متاح. حاول مرة أخرى." : "Connection unavailable. Try again.";
  return ar ? "تعذر إكمال الطلب." : "The request could not be completed.";
}

type SceneLike = { background?: string; height?: number; objects: { kind: string; x: number; y: number; w: number; h: number; text?: string | undefined; size?: number | undefined; color?: string | undefined; fill?: string | undefined; font?: string | undefined; bold?: boolean | undefined; hidden?: boolean | undefined }[] };
/** Layout data exactly as the editor draws it (slideScene output); image sources are never sent. */
export function reviewScenes(scenes: SceneLike[], width = 960): ReviewSlideScene[] {
  return scenes.map((s) => ({
    width,
    height: s.height ?? 540,
    background: s.background ?? "#ffffff",
    objects: s.objects.slice(0, 200).map((o) => ({
      kind: o.kind === "text" || o.kind === "image" ? o.kind : "shape",
      x: o.x,
      y: o.y,
      w: o.w,
      h: o.h,
      ...(o.kind === "text" ? { text: o.text ?? "" } : {}),
      ...(o.size !== undefined ? { size: o.size } : {}),
      ...(o.color ? { color: o.color } : {}),
      ...(o.fill ? { fill: o.fill } : {}),
      ...(o.font ? { font: o.font } : {}),
      ...(o.bold ? { bold: true } : {}),
      ...(o.hidden ? { hidden: true } : {}),
    })),
  }));
}
