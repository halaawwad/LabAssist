import type {
  LearningLessonContent,
  LearningPlanView,
  LearningSource,
  LearningSourceType,
  LessonDiagram,
} from "../contracts/learning-hub";

type Pair = readonly [en: string, ar: string];

export const sourceTypeLabels: Record<LearningSourceType, Pair> = {
  analysis: ["Project analysis", "تحليل المشروع"],
  workspace: ["Team notes", "ملاحظات الفريق"],
  bom: ["Bill of materials", "قائمة المواد"],
  catalog: ["Component catalog", "دليل المكونات"],
  datasheet: ["Datasheet", "ورقة البيانات"],
  guide: ["Verified guide", "دليل موثّق"],
  lesson: ["Lab lesson", "درس المختبر"],
  resource: ["Learning resource", "مصدر تعليمي"],
  plan: ["Weekly plan", "الخطة الأسبوعية"],
  wiring: ["Wiring evidence", "مرجع التوصيل"],
  "team-lesson": ["Team lesson", "درس الفريق"],
  note: ["Team note", "ملاحظة"],
  conversation: ["Mentor conversation", "محادثة المرشد"],
};

/** Only http(s) links stored with a source are ever shown; the model never supplies URLs. */
export const safeUrl = (url: string | undefined) => (url && /^https?:\/\//i.test(url) ? url : null);

const humanize = (value: string) => value.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
/** A readable stand-in for a citation whose source record is not at hand (never the raw id). */
export function fallbackSource(id: string): LearningSource {
  const [type = "", ...rest] = id.split(":");
  const known = (type in sourceTypeLabels ? type : "resource") as LearningSourceType;
  const key = rest[0] ?? "";
  // Ids of analyses, notes and conversations are opaque; catalog-like keys are readable part names.
  const readable = /^[0-9a-f-]{20,}$/i.test(key) ? "" : humanize(key);
  return { id, type: known, title: readable };
}
/** Resolves citation ids against the stored source list, keeping order and dropping duplicates. */
export function resolveSources(refs: string[], sources: LearningSource[]) {
  return [...new Set(refs)].map((r) => sources.find((s) => s.id === r) ?? fallbackSource(r));
}
export function sourceName(s: LearningSource, ar = false) {
  const type = sourceTypeLabels[s.type]?.[ar ? 1 : 0] ?? "";
  return s.title
    ? type && !s.title.toLowerCase().startsWith(type.toLowerCase())
      ? `${s.title} · ${type}`
      : s.title
    : type;
}

export type WeekSummary = {
  week: number;
  startsOn: string;
  endsOn: string;
  goal: string;
  milestone: string;
  total: number;
  done: number;
  percent: number;
  overdue: number;
  current: boolean;
  state: "current" | "overdue" | "done" | "upcoming" | "past";
};
/** Collapsed weekly-plan card data: objective, progress and current/overdue state per week. */
export function weekSummaries(
  plan: Pick<LearningPlanView, "weeks" | "tasks" | "currentWeek">,
): WeekSummary[] {
  return plan.weeks.map((w) => {
    const tasks = plan.tasks.filter((t) => t.week === w.week);
    const done = tasks.filter((t) => t.status === "DONE").length;
    const overdue = tasks.filter((t) => t.overdue).length;
    const current = w.week === plan.currentWeek;
    const state: WeekSummary["state"] =
      tasks.length && done === tasks.length
        ? "done"
        : overdue
          ? "overdue"
          : current
            ? "current"
            : w.week > plan.currentWeek
              ? "upcoming"
              : "past";
    return {
      week: w.week,
      startsOn: w.startsOn,
      endsOn: w.endsOn,
      goal: w.goal,
      milestone: w.milestone,
      total: tasks.length,
      done,
      percent: tasks.length ? Math.round((done / tasks.length) * 100) : 0,
      overdue,
      current,
      state,
    };
  });
}
export const weekStateLabels: Record<WeekSummary["state"], Pair> = {
  current: ["Current week", "الأسبوع الحالي"],
  overdue: ["Overdue tasks", "مهام متأخرة"],
  done: ["Completed", "مكتمل"],
  upcoming: ["Upcoming", "قادم"],
  past: ["Past", "سابق"],
};

/** Where a lesson was opened from, so Back restores the same week and task. */
export type LessonRouteContext = { topicKey: string; taskId?: string; week?: number };

export const lessonBlockLabels = {
  diagrams: ["Visual explanation", "شرح مرئي"],
  pins: ["Pins and their functions", "الأطراف ووظائفها"],
  wiring: ["Wiring table", "جدول التوصيل"],
  steps: ["Step by step", "خطوة بخطوة"],
  testCode: ["Test code", "كود الاختبار"],
  expected: ["Expected output", "المخرجات المتوقعة"],
  mistakes: ["Common mistakes", "أخطاء شائعة"],
  safety: ["Safety", "السلامة"],
  checklist: ["Practice checklist", "قائمة التحقق العملية"],
  checks: ["Check your understanding (optional)", "اختبر فهمك (اختياري)"],
  resources: ["Learn more", "للتعمق أكثر"],
  keyPoints: ["Key points", "النقاط الرئيسية"],
  sources: ["Sources", "المصادر"],
  connections: ["Connections", "التوصيلات"],
  from: ["From", "من"],
  to: ["To", "إلى"],
  wire: ["Wire", "السلك"],
  note: ["Note", "ملاحظة"],
  pin: ["Pin", "الطرف"],
  function: ["Function", "الوظيفة"],
  reveal: ["Show answer", "أظهر الإجابة"],
  correct: ["Correct", "صحيح"],
  incorrect: ["Not quite", "ليس تمامًا"],
  back: ["Back to the plan", "العودة إلى الخطة"],
  askMentor: ["Ask the AI Mentor about this topic", "اسأل المرشد الذكي عن هذا الموضوع"],
  openLab: ["Open in 3D Lab", "افتح في المختبر ثلاثي الأبعاد"],
  optional: [
    "Optional learning: it never changes task completion.",
    "تعلم اختياري: لا يغيّر حالة إنجاز المهمة أبدًا.",
  ],
  legacy: [
    "This lesson was saved before visual explanations were added. It is kept as is; nothing is regenerated automatically.",
    "حُفظ هذا الدرس قبل إضافة الشروحات المرئية. يبقى كما هو، ولا يُعاد توليده تلقائيًا.",
  ],
  noSources: [
    "No stored source was cited; verify values in the datasheet.",
    "لم يُستشهد بمصدر مخزّن؛ تحقّق من القيم في ورقة البيانات.",
  ],
} as const satisfies Record<string, Pair>;

/** Badge for a diagram or wiring table: verified physical wiring vs illustration. */
export function evidenceLabel(
  kind: LessonDiagram["kind"] | "table",
  evidence: "verified" | "illustrative",
  ar = false,
) {
  const pick = (p: Pair) => p[ar ? 1 : 0];
  if (evidence === "verified")
    return pick(["Verified wiring (from a cited guide)", "توصيل موثّق (من دليل مستشهد به)"]);
  if (kind === "wiring" || kind === "pinout" || kind === "table")
    return pick([
      "Illustrative example — not verified wiring. Confirm pins in the datasheet.",
      "مثال توضيحي — ليس توصيلًا موثّقًا. تحقّق من الأطراف في ورقة البيانات.",
    ]);
  return pick(["Conceptual illustration", "رسم توضيحي للمفهوم"]);
}
export const hasRichContent = (c: LearningLessonContent) => Array.isArray(c.diagrams);

/** Visible action on a learning-topic card: open a saved (or in-progress) lesson, or start a new one. */
export const topicActionLabel = (status: "NONE" | "GENERATING" | "READY" | "FAILED", ar = false) =>
  (status === "READY" || status === "GENERATING"
    ? ["Open lesson", "افتح الدرس"]
    : ["Start learning", "ابدأ التعلم"])[ar ? 1 : 0]!;
/** Arabic lessons render right-to-left; code, pin labels and diagrams stay left-to-right. */
export const isRtlLesson = (c: LearningLessonContent) =>
  /\p{Script=Arabic}/u.test(
    `${c.overview} ${c.sections[0]?.heading ?? ""} ${c.sections[0]?.body ?? ""}`,
  );
