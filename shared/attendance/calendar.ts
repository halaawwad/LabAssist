import type { PersonalAttendanceTerm, WorkshopAttendanceStatus } from '../contracts/workshop-attendance'

export function attendanceCalendar(term: PersonalAttendanceTerm, today: string): { day: string; status: WorkshopAttendanceStatus | null }[] {
  const end = term.endsOn && term.endsOn < today ? term.endsOn : today
  const records = new Map(term.days.map(item => [item.day, item.status]))
  const result: { day: string; status: WorkshopAttendanceStatus | null }[] = []
  const cursor = new Date(`${term.startsOn}T00:00:00Z`)
  while (Number.isFinite(cursor.getTime())) {
    const day = cursor.toISOString().slice(0, 10)
    if (day > end) break
    if (cursor.getUTCDay() < 5) result.push({ day, status: records.get(day) ?? null })
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }
  return result.reverse()
}
