import { projectToday } from "./task-dates";
export function taskWeek(day: string = projectToday()): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return "unscheduled";
  const d = new Date(day + "T12:00:00Z");
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== day) return "unscheduled";
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
export function weekEnd(week: string) {
  const d = new Date(week + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + 6);
  return d.toISOString().slice(0, 10);
}
export function taskWeekOptions(tasks: { due?: string; createdOn?: string }[], historical = false) {
  const current = taskWeek(),
    next = new Date(current + "T12:00:00Z");
  next.setUTCDate(next.getUTCDate() + 7);
  const values = new Set([
    ...(historical ? [] : [current, next.toISOString().slice(0, 10)]),
    ...tasks.map((t) => taskWeek(t.due || t.createdOn || "")),
  ]);
  return [...values]
    .sort()
    .reverse()
    .map((id) => ({
      id,
      label:
        id === "unscheduled"
          ? "Without a date · بدون تاريخ"
          : id + " — " + weekEnd(id) + (id === current ? " · Current week" : ""),
    }));
}
export function tasksForWeek<T extends { due?: string; createdOn?: string }>(
  tasks: T[],
  week: string,
): T[] {
  return tasks.filter((t) => taskWeek(t.due || t.createdOn || "") === week);
}
