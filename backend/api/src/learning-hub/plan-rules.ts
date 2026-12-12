import type { PlanDependencyWarning, PlanTaskCategory, PlanTaskStatus } from "../../../../shared/contracts/learning-hub";

export const CATEGORIES: PlanTaskCategory[] = ["DESIGN", "PROCUREMENT", "HARDWARE", "FIRMWARE", "INTEGRATION", "TESTING", "DEBUGGING", "DOCUMENTATION", "DEFENSE"];
export const REQUIRED_CATEGORIES: PlanTaskCategory[] = ["TESTING", "DEBUGGING", "DOCUMENTATION", "DEFENSE"];
export const MAX_TASKS = 120;
export const MAX_WEEKS = 60;

export type DraftTask = {
  key: string;
  week: number;
  title: string;
  description: string;
  category: PlanTaskCategory;
  dependsOn: string[];
  estimatedHours: number | null;
  learningFocus: string;
  sourceRefs: string[];
};
export type DraftPlan = { summary: string; reply: string; weeks: { week: number; goal: string; milestone: string }[]; tasks: DraftTask[] };
export type Reschedule = { reason: string; moves: { taskKey: string; toWeek: number }[] };

const str = { type: "string" };
export const PLAN_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "reply", "weeks", "tasks"],
  properties: {
    summary: str,
    reply: str,
    weeks: { type: "array", items: { type: "object", additionalProperties: false, required: ["week", "goal", "milestone"], properties: { week: { type: "integer" }, goal: str, milestone: str } } },
    tasks: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["key", "week", "title", "description", "category", "dependsOn", "estimatedHours", "learningFocus", "sourceRefs"],
        properties: {
          key: str,
          week: { type: "integer" },
          title: str,
          description: str,
          category: { type: "string", enum: CATEGORIES },
          dependsOn: { type: "array", items: str },
          estimatedHours: { type: "number" },
          learningFocus: str,
          sourceRefs: { type: "array", items: str },
        },
      },
    },
  },
};
export const RESCHEDULE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["reason", "moves"],
  properties: {
    reason: str,
    moves: { type: "array", items: { type: "object", additionalProperties: false, required: ["taskKey", "toWeek"], properties: { taskKey: str, toWeek: { type: "integer" } } } },
  },
};

const text = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim().slice(0, max) : "");
const normal = (value: string) => value.toLowerCase().replace(/[\s,]/g, "").replace(/ohms?/g, "ω");
/** Numbers with an electrical/physical unit, e.g. 3.3 V, 220Ω, 16 MHz, 500 mA, 85 °C. */
const UNIT_VALUE = /\d+(?:[.,]\d+)?\s?(?:[kKmMµunp])?(?:V|A|W|Ω|ohms?|Hz|F|mAh|Ah|°C)(?![\p{L}\p{N}])/gu;

/**
 * Never invent technical facts: a unit-bearing value must appear in the retrieved sources; otherwise it is
 * replaced by a pointer to the datasheet. Returns the cleaned text and whether anything was removed.
 */
export function guardFacts(value: string, sourceText: string) {
  const source = normal(sourceText);
  let removed = false;
  const cleaned = value.replace(UNIT_VALUE, (match) => {
    if (source.includes(normal(match))) return match;
    removed = true;
    return "[value: check the datasheet]";
  });
  return { cleaned, removed };
}

/** Dependency keys that form a cycle, or null. */
export function findCycle(tasks: { key: string; dependsOn: string[] }[]) {
  const deps = new Map(tasks.map((t) => [t.key, t.dependsOn]));
  const state = new Map<string, 1 | 2>();
  const visit = (key: string, path: string[]): string[] | null => {
    if (state.get(key) === 2) return null;
    if (state.get(key) === 1) return [...path, key];
    state.set(key, 1);
    for (const next of deps.get(key) ?? []) {
      const found = visit(next, [...path, key]);
      if (found) return found;
    }
    state.set(key, 2);
    return null;
  };
  for (const t of tasks) {
    const found = visit(t.key, []);
    if (found) return found;
  }
  return null;
}

/** Validates and repairs a model plan. Null means unusable (the caller reports a failed AI response). */
export function validatePlan(raw: unknown, context: { weekCount: number; sourceIds: Set<string>; sourceText: string }): (DraftPlan & { repaired: string[] }) | null {
  if (!raw || typeof raw !== "object") return null;
  const input = raw as Record<string, unknown>;
  const repaired: string[] = [];
  const facts = (value: string) => {
    const { cleaned, removed } = guardFacts(value, context.sourceText);
    if (removed) repaired.push("unverified-value");
    return cleaned;
  };
  if (!Array.isArray(input.tasks) || !input.tasks.length || input.tasks.length > MAX_TASKS) return null;
  const tasks: DraftTask[] = [];
  const keys = new Set<string>();
  for (const item of input.tasks as Record<string, unknown>[]) {
    const key = text(item?.key, 4).toUpperCase();
    const week = Number(item?.week);
    const category = item?.category as PlanTaskCategory;
    const title = facts(text(item?.title, 200));
    if (!/^T\d{1,3}$/.test(key) || keys.has(key) || !Number.isInteger(week) || week < 1 || week > context.weekCount || !CATEGORIES.includes(category) || !title) return null;
    keys.add(key);
    const hours = Number(item?.estimatedHours);
    const refs = Array.isArray(item?.sourceRefs) ? (item.sourceRefs as unknown[]).filter((r): r is string => typeof r === "string") : [];
    const known = refs.filter((r) => context.sourceIds.has(r));
    if (known.length !== refs.length) repaired.push("unknown-source");
    tasks.push({
      key,
      week,
      title,
      description: facts(text(item?.description, 2000)),
      category,
      dependsOn: Array.isArray(item?.dependsOn) ? [...new Set((item.dependsOn as unknown[]).filter((d): d is string => typeof d === "string").map((d) => d.toUpperCase()))] : [],
      estimatedHours: Number.isFinite(hours) && hours > 0 && hours <= 80 ? Math.round(hours * 10) / 10 : null,
      learningFocus: facts(text(item?.learningFocus, 1000)),
      sourceRefs: [...new Set(known)].slice(0, 12),
    });
  }
  for (const t of tasks) {
    const valid = t.dependsOn.filter((d) => d !== t.key && keys.has(d));
    if (valid.length !== t.dependsOn.length) repaired.push("unknown-dependency");
    t.dependsOn = valid;
  }
  if (findCycle(tasks)) return null;
  if (!REQUIRED_CATEGORIES.every((c) => tasks.some((t) => t.category === c))) return null;
  for (const t of tasks)
    if (t.category === "DEFENSE" && t.week < context.weekCount - 1) {
      t.week = context.weekCount;
      repaired.push("defense-moved-to-final-week");
    }
  const weeks = (Array.isArray(input.weeks) ? (input.weeks as Record<string, unknown>[]) : [])
    .map((w) => ({ week: Number(w?.week), goal: facts(text(w?.goal, 500)), milestone: facts(text(w?.milestone, 300)) }))
    .filter((w, i, all) => Number.isInteger(w.week) && w.week >= 1 && w.week <= context.weekCount && all.findIndex((x) => x.week === w.week) === i);
  if (!weeks.some((w) => w.milestone)) return null;
  return { summary: facts(text(input.summary, 4000)), reply: facts(text(input.reply, 2000)), weeks, tasks, repaired };
}

/** Keeps only moves of unfinished tasks into the current week or later. */
export function validateReschedule(raw: unknown, context: { tasks: { key: string; week: number; status: PlanTaskStatus }[]; currentWeek: number; weekCount: number }): Reschedule | null {
  if (!raw || typeof raw !== "object") return null;
  const input = raw as Record<string, unknown>;
  if (!Array.isArray(input.moves)) return null;
  const byKey = new Map(context.tasks.map((t) => [t.key, t]));
  const seen = new Set<string>();
  const moves: Reschedule["moves"] = [];
  for (const m of input.moves as Record<string, unknown>[]) {
    const key = text(m?.taskKey, 4).toUpperCase();
    const toWeek = Number(m?.toWeek);
    const task = byKey.get(key);
    if (!task || task.status === "DONE" || seen.has(key) || !Number.isInteger(toWeek) || toWeek < context.currentWeek || toWeek > context.weekCount || toWeek === task.week) continue;
    seen.add(key);
    moves.push({ taskKey: key, toWeek });
  }
  return { reason: text(input.reason, 1000), moves };
}

export function dependencyWarnings(tasks: { key: string; week: number; status: PlanTaskStatus; dependsOn: string[] }[]): PlanDependencyWarning[] {
  const byKey = new Map(tasks.map((t) => [t.key, t]));
  const warnings: PlanDependencyWarning[] = [];
  for (const t of tasks)
    for (const d of t.dependsOn) {
      const dep = byKey.get(d);
      if (!dep) warnings.push({ taskKey: t.key, dependsOn: d, reason: "MISSING" });
      else if (dep.week > t.week) warnings.push({ taskKey: t.key, dependsOn: d, reason: "SCHEDULED_LATER" });
      else if (t.status !== "TODO" && dep.status !== "DONE") warnings.push({ taskKey: t.key, dependsOn: d, reason: "NOT_DONE" });
    }
  return warnings;
}

const DAY = 86400000;
const dateOnly = (iso: string) => Date.parse(iso + "T00:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** Seven-day weeks from start to end; the last week ends on the semester end date. */
export function planWeeks(startsOn: string, endsOn: string) {
  const start = dateOnly(startsOn), end = dateOnly(endsOn);
  const count = Math.min(Math.ceil((end - start + DAY) / (7 * DAY)), MAX_WEEKS);
  return Array.from({ length: count }, (_, i) => ({
    week: i + 1,
    startsOn: iso(start + i * 7 * DAY),
    endsOn: iso(Math.min(start + (i * 7 + 6) * DAY, end)),
  }));
}
export function currentWeek(weeks: { week: number; startsOn: string; endsOn: string }[], today: string) {
  if (!weeks.length) return 1;
  if (today < weeks[0].startsOn) return 1;
  return weeks.find((w) => today >= w.startsOn && today <= w.endsOn)?.week ?? weeks[weeks.length - 1].week;
}

/** Palestine local calendar parts (the product's single timezone). */
export const PALESTINE_TZ = "Asia/Hebron";
export function palestineParts(now: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: PALESTINE_TZ, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday),
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}
export const palestineDate = (value: Date) => palestineParts(value).date;
const dayDiff = (from: string, to: string) => Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86400000);

/** Overdue: unfinished and its scheduled week has ended. Rescheduling moves the week; completion clears it. */
export function isOverdue(task: { status: PlanTaskStatus; week: number }, weekEnds: Map<number, string>, today: string) {
  const end = weekEnds.get(task.week);
  return task.status !== "DONE" && !!end && end < today;
}

export function planProgress(
  weeks: { week: number; startsOn: string; endsOn: string }[],
  tasks: { week: number; status: PlanTaskStatus; completedOn: string | null }[],
  today: string,
  endsOn: string,
) {
  const weekEnds = new Map(weeks.map((w) => [w.week, w.endsOn]));
  const total = tasks.length;
  const completed = tasks.filter((t) => t.status === "DONE").length;
  const pct = (n: number) => (total ? Math.round((100 * n) / total) : 0);
  const weekly = weeks
    .filter((w) => w.startsOn <= today)
    .map((w) => {
      const cut = w.endsOn < today ? w.endsOn : today;
      return pct(tasks.filter((t) => t.status === "DONE" && t.completedOn && t.completedOn <= cut).length);
    });
  return {
    today,
    currentWeek: currentWeek(weeks, today),
    weekCount: weeks.length,
    total,
    completed,
    remaining: total - completed,
    overdue: tasks.filter((t) => isOverdue(t, weekEnds, today)).length,
    percent: pct(completed),
    daysRemaining: Math.max(0, dayDiff(today, endsOn)),
    weeksRemaining: weeks.filter((w) => w.endsOn >= today).length,
    weekly,
  };
}
