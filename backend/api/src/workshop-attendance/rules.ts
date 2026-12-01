/** Calendar dates are ISO dates, independent of the server's local timezone. */
export function isWorkingDay(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(`${day}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day) return false;
  return date.getUTCDay() !== 5 && date.getUTCDay() !== 6;
}

export type AttendanceDecision = "PRESENT" | "ABSENT";

/** Confirmation requires a decision for each enrolled student. */
export function isCompleteAttendance(
  studentIds: readonly string[],
  decisions: Readonly<Record<string, AttendanceDecision | undefined>>,
): boolean {
  return studentIds.every((id) => decisions[id] === "PRESENT" || decisions[id] === "ABSENT");
}

export type GroupDay = {
  day: string;
  confirmed: boolean;
  statuses: Readonly<Record<string, AttendanceDecision | undefined>>;
};

/** Count consecutive fully confirmed group absences ending on a working day. */
export function groupAbsenceStreak(
  through: string,
  startsOn: string,
  members: readonly string[],
  records: readonly GroupDay[],
): number {
  if (!isWorkingDay(through) || !isWorkingDayOrWeekend(startsOn) || through < startsOn || !members.length) return 0;
  const byDay = new Map(records.map((record) => [record.day, record]));
  let streak = 0;
  for (let date = new Date(`${through}T00:00:00Z`); ; date.setUTCDate(date.getUTCDate() - 1)) {
    const day = date.toISOString().slice(0, 10);
    if (day < startsOn) break;
    if (!isWorkingDay(day)) continue;
    const record = byDay.get(day);
    if (!record?.confirmed || !members.every((id) => record.statuses[id] === "ABSENT")) break;
    streak++;
  }
  return streak;
}

function isWorkingDayOrWeekend(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(`${day}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

export function isEscalationDay(streak: number): boolean {
  return Number.isInteger(streak) && streak >= 15 && (streak - 15) % 5 === 0;
}
