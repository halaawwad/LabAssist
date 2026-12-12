/** Palestine (Asia/Hebron) wall-clock helpers shared by the Web and Mobile meeting clients.
 * Mirrors backend/api/src/meetings/meeting-time.ts; persisted values are UTC instants. */
export const MEETING_TIME_ZONE = "Asia/Hebron";
const fields = (instant: Date) => Object.fromEntries(
  new Intl.DateTimeFormat("en-US", { timeZone: MEETING_TIME_ZONE, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
    .formatToParts(instant).filter((p) => p.type !== "literal").map((p) => [p.type, Number(p.value)]),
) as Record<"year" | "month" | "day" | "hour" | "minute" | "second", number>;
const offset = (instant: Date) => { const p = fields(instant); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(instant.getTime() / 1000) * 1000; };
const pad = (n: number) => String(n).padStart(2, "0");
/** Local Palestine date (YYYY-MM-DD) and time (HH:mm) to an ISO instant, or null when invalid. */
export function palestineToIso(date: string, time: string) {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date), t = /^(\d{2}):(\d{2})$/.exec(time);
  if (!d || !t) return null;
  const [year, month, day, hour, minute] = [d[1], d[2], d[3], t[1], t[2]].map(Number) as [number, number, number, number, number];
  const wall = Date.UTC(year, month - 1, day, hour, minute), check = new Date(wall);
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day || hour > 23 || minute > 59) return null;
  let guess = wall - offset(new Date(wall));
  guess = wall - offset(new Date(guess));
  return new Date(guess).toISOString();
}
export function palestineParts(iso: string | Date) {
  const p = fields(new Date(iso));
  return { date: `${p.year}-${pad(p.month)}-${pad(p.day)}`, time: `${pad(p.hour)}:${pad(p.minute)}` };
}
export function formatMeetingTime(startsAt: string, endsAt: string, locale = "en-GB") {
  const day = new Intl.DateTimeFormat(locale, { timeZone: MEETING_TIME_ZONE, weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(new Date(startsAt));
  const time = (iso: string) => new Intl.DateTimeFormat(locale, { timeZone: MEETING_TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
  return `${day} · ${time(startsAt)}–${time(endsAt)}`;
}
/** Month grid (6 weeks, Saturday first as used in Palestine) of local dates for a YYYY-MM month key. */
export function monthGrid(month: string) {
  const [y = 1970, m = 1] = month.split("-").map(Number), first = new Date(Date.UTC(y, m - 1, 1)), lead = (first.getUTCDay() + 1) % 7;
  return Array.from({ length: 42 }, (_, i) => new Date(Date.UTC(y, m - 1, 1 - lead + i)).toISOString().slice(0, 10));
}
export const shiftMonth = (month: string, delta: number) => { const [y = 1970, m = 1] = month.split("-").map(Number), d = new Date(Date.UTC(y, m - 1 + delta, 1)); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`; };
export const MEETING_TYPE_LABELS = { ONLINE: { en: "Online Meeting", ar: "اجتماع عبر الإنترنت" }, WORKSHOP: { en: "Workshop", ar: "الورشة" }, SUPERVISOR_OFFICE: { en: "Supervisor Office", ar: "مكتب المشرف" } } as const;
export const MEET_URL_PATTERN = /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}(\?\S*)?$/;

/** True only after 15:30 in Palestine local time. */
export function workshopAccessNotice(type: string | null | undefined, startsAt: string | null | undefined) {
  if (type !== "WORKSHOP" || !startsAt || !Number.isFinite(Date.parse(startsAt))) return false;
  const p = fields(new Date(startsAt));
  return p.hour > 15 || (p.hour === 15 && (p.minute > 30 || (p.minute === 30 && p.second > 0)));
}
export const WORKSHOP_ACCESS_NOTICE = {
  en: "Workshop Access Notice: The entrance on the Workshop Manager's side closes at 3:30 PM.",
  ar: "تنبيه: يُغلق باب الورشة من جهة مسؤول الورشة الساعة 3:30 مساءً.",
} as const;
