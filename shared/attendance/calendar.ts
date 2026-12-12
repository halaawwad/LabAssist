import type {
  PersonalAttendanceTerm,
  WorkshopAttendanceStatus,
} from "../contracts/workshop-attendance";

export function attendanceCalendar(
  term: PersonalAttendanceTerm,
  today: string,
): { day: string; status: WorkshopAttendanceStatus | null }[] {
  if (term.endsOn && term.endsOn < today)
    return term.days
      .filter(
        (item) =>
          item.day >= term.startsOn &&
          item.day <= term.endsOn! &&
          new Date(item.day + "T00:00:00Z").getUTCDay() < 5,
      )
      .map((item) => ({ day: item.day, status: item.status }))
      .sort((a, b) => b.day.localeCompare(a.day));
  const end = term.endsOn && term.endsOn < today ? term.endsOn : today;
  const records = new Map(term.days.map((item) => [item.day, item.status]));
  const result: { day: string; status: WorkshopAttendanceStatus | null }[] = [];
  const cursor = new Date(`${term.startsOn}T00:00:00Z`);
  while (Number.isFinite(cursor.getTime())) {
    const day = cursor.toISOString().slice(0, 10);
    if (day > end) break;
    if (cursor.getUTCDay() < 5) result.push({ day, status: records.get(day) ?? null });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return result.reverse();
}
