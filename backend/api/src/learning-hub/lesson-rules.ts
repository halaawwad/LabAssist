import { createHash } from "node:crypto";
import type { LearningLessonContent, LearningLessonSectionKind, LearningTopicKind, PlanTaskCategory } from "../../../../shared/contracts/learning-hub";
import { guardFacts } from "./plan-rules";

export type TopicSeed = { key: string; kind: LearningTopicKind; title: string; titleAr: string | null };
const MAX_TOPICS = 6;

const CATEGORY_TOPIC: Record<PlanTaskCategory, [string, string]> = {
  DESIGN: ["Designing the system block diagram", "تصميم المخطط الصندوقي للنظام"],
  PROCUREMENT: ["Choosing and verifying components", "اختيار المكونات والتحقق منها"],
  HARDWARE: ["Safe circuit assembly and wiring practice", "تجميع الدوائر وتوصيلها بأمان"],
  FIRMWARE: ["Structuring embedded firmware", "بناء البرنامج المدمج"],
  INTEGRATION: ["Integrating hardware with firmware", "دمج العتاد مع البرنامج المدمج"],
  TESTING: ["Testing and measuring a circuit", "اختبار الدائرة والقياس"],
  DEBUGGING: ["Systematic hardware and firmware debugging", "تتبع أعطال العتاد والبرنامج بشكل منهجي"],
  DOCUMENTATION: ["Documenting a hardware project", "توثيق مشروع عتاد"],
  DEFENSE: ["Presenting and defending the project", "عرض المشروع ومناقشته"],
};
const WIRING: PlanTaskCategory[] = ["DESIGN", "HARDWARE", "INTEGRATION", "TESTING", "DEBUGGING"];
const PROGRAMMING: PlanTaskCategory[] = ["FIRMWARE", "INTEGRATION", "DEBUGGING"];

const normalize = (value: string) => value.toLowerCase().replace(/\s+/g, " ").trim();
export const topicKey = (kind: LearningTopicKind, title: string) =>
  `${kind}-${createHash("sha256").update(normalize(title)).digest("hex").slice(0, 16)}`;

/**
 * Deterministic topic titles for a task (no AI call): its learning focus, the catalog parts it touches
 * (component, wiring and programming as the category warrants) and one concept for the category.
 * The same title always yields the same key, so lessons are shared across tasks of a workspace.
 */
export function taskTopics(
  task: { title: string; description: string; category: PlanTaskCategory; learningFocus: string; sourceRefs: string[] },
  parts: { key: string; name: string }[],
): TopicSeed[] {
  const out: TopicSeed[] = [];
  const add = (kind: LearningTopicKind, title: string, titleAr: string | null) => {
    const key = topicKey(kind, title);
    if (out.length < MAX_TOPICS && !out.some((t) => t.key === key)) out.push({ key, kind, title, titleAr });
  };
  const focus = task.learningFocus
    .split(/[;\n؛]|,\s|،\s?/u)
    .map((s) => s.replace(/\s+/g, " ").trim().replace(/[.]$/, ""))
    .filter((s) => s.length >= 3)
    .map((s) => s.slice(0, 160));
  for (const f of focus.slice(0, 3)) add(task.category === "FIRMWARE" ? "programming" : "concept", f, null);
  const text = `${task.title} ${task.description}`.toLowerCase();
  const refs = new Set(task.sourceRefs.filter((r) => r.startsWith("catalog:")).map((r) => r.slice(8)));
  const touched = parts.filter((p) => refs.has(p.key) || (p.name.length >= 3 && text.includes(p.name.toLowerCase()))).slice(0, 2);
  for (const p of touched) {
    add("component", `${p.name}: how it works`, `${p.name}: كيف يعمل`);
    if (WIRING.includes(task.category)) add("wiring", `Wiring the ${p.name}`, `توصيل ${p.name}`);
    if (PROGRAMMING.includes(task.category)) add("programming", `Programming the ${p.name}`, `برمجة ${p.name}`);
  }
  const [en, ar] = CATEGORY_TOPIC[task.category];
  add("concept", en, ar);
  return out;
}

const SECTION_KINDS: LearningLessonSectionKind[] = ["CONCEPT", "COMPONENT", "WIRING", "PROGRAMMING", "SAFETY"];
const str = { type: "string" };
export const LESSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["overview", "sections", "keyPoints"],
  properties: {
    overview: str,
    sections: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["kind", "heading", "body", "code", "sourceRefs"],
        properties: { kind: { type: "string", enum: SECTION_KINDS }, heading: str, body: str, code: str, sourceRefs: { type: "array", items: str } },
      },
    },
    keyPoints: { type: "array", items: str },
  },
};

const clean = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim().slice(0, max) : "");

/** Accepts a model answer only if it is a usable lesson; unknown citations are dropped and unsourced values masked. */
export function validateLesson(raw: unknown, context: { sourceIds: Set<string>; sourceText: string }): LearningLessonContent | null {
  if (!raw || typeof raw !== "object") return null;
  const input = raw as Record<string, unknown>;
  if (!Array.isArray(input.sections)) return null;
  const fact = (value: string) => guardFacts(value, context.sourceText).cleaned;
  const sections = (input.sections as Record<string, unknown>[])
    .slice(0, 8)
    .map((s) => ({
      kind: SECTION_KINDS.includes(s?.kind as LearningLessonSectionKind) ? (s.kind as LearningLessonSectionKind) : "CONCEPT",
      heading: clean(s?.heading, 160),
      body: fact(clean(s?.body, 4000)),
      code: fact(clean(s?.code, 4000)),
      sourceRefs: [...new Set((Array.isArray(s?.sourceRefs) ? s.sourceRefs : []).filter((r): r is string => typeof r === "string" && context.sourceIds.has(r)))].slice(0, 10),
    }))
    .filter((s) => s.heading && s.body);
  if (!sections.length) return null;
  return {
    overview: fact(clean(input.overview, 2000)),
    sections,
    keyPoints: (Array.isArray(input.keyPoints) ? input.keyPoints : []).map((k) => fact(clean(k, 300))).filter(Boolean).slice(0, 8),
  };
}

/** Reminder slots in Palestine time: 08:00 Sunday–Thursday, 21:00 Wednesday/Thursday (with a catch-up window). */
export const MORNING_FROM = 8 * 60;
export const MORNING_UNTIL = 12 * 60;
export const EVENING_FROM = 21 * 60;
export type ReminderSlot = "MORNING" | "EVENING";
export function reminderSlots(local: { weekday: number; minutes: number }): ReminderSlot[] {
  const slots: ReminderSlot[] = [];
  if (local.weekday >= 0 && local.weekday <= 4 && local.minutes >= MORNING_FROM && local.minutes < MORNING_UNTIL) slots.push("MORNING");
  if ((local.weekday === 3 || local.weekday === 4) && local.minutes >= EVENING_FROM) slots.push("EVENING");
  return slots;
}

/** Deterministic bilingual reminder text naming the specific unfinished tasks. */
export function reminderMessage(slot: ReminderSlot, workspaceTitle: string, tasks: { key: string; title: string; overdue: boolean }[]) {
  const shown = tasks.slice(0, 3).map((t) => `${t.key} ${t.title}`).join("; ");
  const more = tasks.length - 3;
  const overdue = tasks.filter((t) => t.overdue).length;
  const en =
    (slot === "MORNING" ? `Good morning! Today's tasks in “${workspaceTitle}”: ` : `Reminder: still incomplete in “${workspaceTitle}”: `) +
    shown + (more > 0 ? ` (+${more} more)` : "") + (overdue ? ` · ${overdue} overdue` : "");
  const ar =
    (slot === "MORNING" ? `صباح الخير! مهام اليوم في «${workspaceTitle}»: ` : `تذكير: مهام غير مكتملة في «${workspaceTitle}»: `) +
    shown + (more > 0 ? ` (+${more} أخرى)` : "") + (overdue ? ` · ${overdue} متأخرة` : "");
  return `${en} · ${ar}`;
}
