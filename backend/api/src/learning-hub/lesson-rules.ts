import { createHash } from "node:crypto";
import type { LearningLessonContent, LearningLessonSectionKind, LearningTopicKind, LessonCheck, PlanTaskCategory } from "../../../../shared/contracts/learning-hub";
import { DIAGRAM_COLORS, DIAGRAM_KINDS, GroundingContext, citations, cleanText, fallbackDiagram, groundText, validateDiagrams, validateWiring } from "./lesson-diagrams";

export type TopicSeed = {
  key: string;
  kind: LearningTopicKind;
  title: string;
  titleAr: string | null;
  partKey: string | null;
  /** Keys of the earlier fragment titles of this topic, so lessons saved under them stay linked (never regenerated). */
  aliasKeys?: string[];
};

const CONJUNCTION = /^(?:and|or|&|as well as|plus|و)\s*/iu;
const capitalize = (value: string) => value.charAt(0).toLocaleUpperCase() + value.slice(1);
/**
 * Splits a plan's learning focus into standalone topic titles (no AI): a list item that only continues the previous
 * one ("…, and probe variation") is joined to it, a leftover leading conjunction is dropped and titles start upper-case.
 * `raw` keeps the fragments the earlier splitter produced, for linking lessons saved under those titles.
 */
export function focusTitles(learningFocus: string) {
  const out: { title: string; raw: string[] }[] = [];
  for (const group of learningFocus.split(/[;\n؛]/u)) {
    for (const piece of group.split(/,\s|،\s?/u)) {
      const raw = piece.replace(/\s+/g, " ").trim().replace(/[.]$/, "");
      if (raw.length < 3) continue;
      const rest = raw.replace(CONJUNCTION, "").trim();
      const last = out.at(-1);
      if (rest !== raw && last && last.title.length + raw.length < 100 && group.includes(last.raw.at(-1)!)) {
        last.title = `${last.title} ${raw}`;
        last.raw.push(raw);
      } else if (rest.length >= 3) out.push({ title: capitalize(rest).slice(0, 160), raw: [raw.slice(0, 160)] });
    }
  }
  return out;
}
/** Display form of a stored lesson title saved before titles were cleaned up (stored content is not changed). */
export const displayTopicTitle = (title: string) => {
  const rest = title.replace(CONJUNCTION, "").trim();
  return rest.length >= 3 ? capitalize(rest) : title;
};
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

/** The catalog parts a task itself is about (cited or named), at most two: the project context of its focus topics. */
export function taskParts(task: { title: string; description: string; sourceRefs: string[] }, parts: { key: string; name: string }[]) {
  const text = `${task.title} ${task.description}`.toLowerCase();
  const refs = new Set(task.sourceRefs.filter((r) => r.startsWith("catalog:")).map((r) => r.slice(8)));
  return parts.filter((p) => refs.has(p.key) || (p.name.length >= 3 && text.includes(p.name.toLowerCase()))).slice(0, 2);
}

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
  const add = (kind: LearningTopicKind, title: string, titleAr: string | null, partKey: string | null, raw: string[] = []) => {
    const key = topicKey(kind, title);
    const aliasKeys = [...new Set(raw.map((r) => topicKey(kind, r)))].filter((k) => k !== key);
    if (out.length < MAX_TOPICS && !out.some((t) => t.key === key))
      out.push({ key, kind, title, titleAr, partKey, ...(aliasKeys.length ? { aliasKeys } : {}) });
  };
  const named = (text: string) => parts.find((p) => p.name.length >= 3 && text.toLowerCase().includes(p.name.toLowerCase()))?.key ?? null;
  for (const f of focusTitles(task.learningFocus).slice(0, 3))
    add(task.category === "FIRMWARE" ? "programming" : "concept", f.title, null, named(f.title), f.raw);
  for (const p of taskParts(task, parts)) {
    add("component", `${p.name}: how it works`, `${p.name}: كيف يعمل`, p.key);
    if (WIRING.includes(task.category)) add("wiring", `Wiring the ${p.name}`, `توصيل ${p.name}`, p.key);
    if (PROGRAMMING.includes(task.category)) add("programming", `Programming the ${p.name}`, `برمجة ${p.name}`, p.key);
  }
  const [en, ar] = CATEGORY_TOPIC[task.category];
  add("concept", en, ar, null);
  return out;
}

const SECTION_KINDS: LearningLessonSectionKind[] = ["CONCEPT", "COMPONENT", "WIRING", "PROGRAMMING", "SAFETY"];
const str = { type: "string" };
const strs = { type: "array", items: str };
const obj = (properties: Record<string, unknown>) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties });
const colorEnum = { type: "string", enum: DIAGRAM_COLORS };
/** One structured diagram, shared by lessons and the AI mentor. */
export const DIAGRAM_ITEM_SCHEMA = obj({
  kind: { type: "string", enum: DIAGRAM_KINDS },
  title: str,
  caption: str,
  nodes: {
    type: "array",
    items: obj({
      id: str,
      label: str,
      sublabel: str,
      role: { type: "string", enum: ["controller", "sensor", "actuator", "power", "module", "passive", "concept"] },
      pins: { type: "array", items: obj({ id: str, label: str, function: str }) },
    }),
  },
  edges: { type: "array", items: obj({ from: str, to: str, label: str, color: colorEnum, style: { type: "string", enum: ["solid", "dashed"] }, arrow: { type: "boolean" } }) },
  signals: { type: "array", items: obj({ label: str, levels: { type: "array", items: { type: "integer" } } }) },
  legend: { type: "array", items: obj({ color: colorEnum, label: str }) },
  sourceRefs: strs,
});
/** Strict structured output (no nullable types, so it suits both providers): empty strings/arrays mean "not applicable". */
export const LESSON_SCHEMA = obj({
  overview: str,
  sections: { type: "array", items: obj({ kind: { type: "string", enum: SECTION_KINDS }, heading: str, body: str, code: str, sourceRefs: strs }) },
  keyPoints: strs,
  pins: { type: "array", items: obj({ pin: str, function: str, sourceRefs: strs }) },
  wiring: obj({ rows: { type: "array", items: obj({ from: str, to: str, wire: str, note: str }) }, sourceRefs: strs }),
  steps: strs,
  testCode: obj({ language: str, code: str, expectedOutput: str }),
  mistakes: strs,
  safety: strs,
  checklist: strs,
  checks: { type: "array", items: obj({ question: str, options: strs, answer: { type: "integer" }, explanation: str }) },
  resources: strs,
  diagrams: { type: "array", items: DIAGRAM_ITEM_SCHEMA },
});

export type LessonContext = GroundingContext & { topicKind: LearningTopicKind; title: string; parts: { key: string; name: string }[] };
const list = (value: unknown, max: number, size: number, ctx: GroundingContext) =>
  (Array.isArray(value) ? value : []).map((v) => groundText(cleanText(v, size), ctx)).filter(Boolean).slice(0, max);

/**
 * Accepts a model answer only if it is a usable lesson; unknown citations are dropped, unsourced values masked,
 * URLs that are not retrieved sources removed and physical wiring kept only when a verified source shows it.
 */
export function validateLesson(raw: unknown, context: LessonContext | { sourceIds: Set<string>; sourceText: string }): LearningLessonContent | null {
  if (!raw || typeof raw !== "object") return null;
  const ctx: LessonContext = { verifiedText: new Map(), urls: new Set(), topicKind: "concept", title: "", parts: [], ...context };
  const input = raw as Record<string, unknown>;
  if (!Array.isArray(input.sections)) return null;
  const fact = (value: string) => groundText(value, ctx);
  const sections = (input.sections as Record<string, unknown>[])
    .slice(0, 8)
    .map((s) => ({
      kind: SECTION_KINDS.includes(s?.kind as LearningLessonSectionKind) ? (s.kind as LearningLessonSectionKind) : "CONCEPT",
      heading: cleanText(s?.heading, 160),
      body: fact(cleanText(s?.body, 4000)),
      code: fact(cleanText(s?.code, 4000)),
      sourceRefs: citations(s?.sourceRefs, ctx),
    }))
    .filter((s) => s.heading && s.body);
  if (!sections.length) return null;
  const test = input.testCode as Record<string, unknown> | undefined;
  const code = fact(cleanText(test?.code, 4000));
  const checks: LessonCheck[] = (Array.isArray(input.checks) ? input.checks : [])
    .map((c: Record<string, unknown>) => ({
      question: fact(cleanText(c?.question, 300)),
      options: (Array.isArray(c?.options) ? c.options : []).map((o) => fact(cleanText(o, 160))).filter(Boolean).slice(0, 4),
      answer: Number(c?.answer),
      explanation: fact(cleanText(c?.explanation, 400)),
    }))
    .filter((c) => c.question && c.options.length >= 2 && Number.isInteger(c.answer) && c.answer >= 0 && c.answer < c.options.length)
    .slice(0, 4);
  const diagrams = validateDiagrams(input.diagrams, ctx);
  return {
    overview: fact(cleanText(input.overview, 2000)),
    sections,
    keyPoints: list(input.keyPoints, 8, 300, ctx),
    topicKind: ctx.topicKind,
    parts: ctx.parts.slice(0, 4),
    pins: (Array.isArray(input.pins) ? input.pins : [])
      .map((p: Record<string, unknown>) => ({ pin: groundText(cleanText(p?.pin, 24), ctx, true), function: fact(cleanText(p?.function, 200)), sourceRefs: citations(p?.sourceRefs, ctx, 4) }))
      .filter((p) => p.pin && p.function)
      .slice(0, 20),
    wiring: validateWiring(input.wiring, ctx),
    steps: list(input.steps, 12, 400, ctx),
    testCode: code ? { language: cleanText(test?.language, 30) || "cpp", code, expectedOutput: fact(cleanText(test?.expectedOutput, 1000)) } : null,
    mistakes: list(input.mistakes, 8, 300, ctx),
    safety: list(input.safety, 6, 300, ctx),
    checklist: list(input.checklist, 10, 200, ctx),
    checks,
    resources: citations(input.resources, ctx, 8),
    // Visuals are mandatory: if every model diagram is invalid, a labelled conceptual map is stored instead.
    diagrams: diagrams.length ? diagrams : [fallbackDiagram(ctx.title || sections[0].heading, sections.map((s) => s.heading))],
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
