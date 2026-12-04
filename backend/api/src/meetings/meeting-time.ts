/** Palestine local time helpers. Persisted values are UTC instants; wall-clock rules come from the IANA zone. */
export const MEETING_TIME_ZONE = "Asia/Hebron";
const parts = (instant: Date, timeZone: string) => {
  const values = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(instant)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, Number(part.value)]),
  ) as Record<"year" | "month" | "day" | "hour" | "minute" | "second", number>;
  return values;
};
/** Offset in milliseconds between the zone's wall clock and UTC at an instant. */
export function zoneOffset(instant: Date, timeZone = MEETING_TIME_ZONE) {
  const p = parts(instant, timeZone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(instant.getTime() / 1000) * 1000;
}
/** Converts a wall-clock date and time in the zone to an instant. Times inside a spring-forward gap move forward. */
export function zonedTimeToInstant(date: string, time: string, timeZone = MEETING_TIME_ZONE) {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date), t = /^(\d{2}):(\d{2})$/.exec(time);
  if (!d || !t) throw new RangeError("Invalid local date or time");
  const wall = Date.UTC(+d[1], +d[2] - 1, +d[3], +t[1], +t[2]);
  const check = new Date(wall);
  if (check.getUTCMonth() !== +d[2] - 1 || check.getUTCDate() !== +d[3] || +t[1] > 23 || +t[2] > 59) throw new RangeError("Invalid local date or time");
  let guess = wall - zoneOffset(new Date(wall), timeZone);
  guess = wall - zoneOffset(new Date(guess), timeZone);
  return new Date(guess);
}
export function localDateTime(instant: Date, timeZone = MEETING_TIME_ZONE) {
  const p = parts(instant, timeZone), pad = (n: number) => String(n).padStart(2, "0");
  return { date: `${p.year}-${pad(p.month)}-${pad(p.day)}`, time: `${pad(p.hour)}:${pad(p.minute)}` };
}
/** Weekly occurrences that keep the same local start time and duration across daylight-saving changes. */
export function weeklyOccurrences(startsAt: Date, endsAt: Date, count: number, timeZone = MEETING_TIME_ZONE) {
  const duration = endsAt.getTime() - startsAt.getTime(), first = localDateTime(startsAt, timeZone);
  const [y, m, d] = first.date.split("-").map(Number);
  return Array.from({ length: count }, (_, index) => {
    const day = new Date(Date.UTC(y, m - 1, d + 7 * index)), date = day.toISOString().slice(0, 10);
    const starts = zonedTimeToInstant(date, first.time, timeZone);
    return { index: index + 1, startsAt: starts, endsAt: new Date(starts.getTime() + duration) };
  });
}
