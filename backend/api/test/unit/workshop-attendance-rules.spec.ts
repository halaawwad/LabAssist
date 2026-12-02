import { groupAbsenceStreak, isCompleteAttendance, isEscalationDay, isWorkingDay, type GroupDay } from "../../src/workshop-attendance/rules";

describe("workshop attendance rules", () => {
  it("accepts Sunday through Thursday, excluding weekends and invalid dates", () => {
    expect(["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03"].every(isWorkingDay)).toBe(true);
    expect(["2026-12-04", "2026-12-05", "2026-02-30", "bad"].some(isWorkingDay)).toBe(false);
  });
  it("requires an explicit decision for every student", () => {
    expect(isCompleteAttendance(["a", "b"], { a: "PRESENT", b: "ABSENT" })).toBe(true);
    expect(isCompleteAttendance(["a", "b"], { a: "ABSENT" })).toBe(false);
  });
  it("escalates at 15 and every additional five consecutive working days", () => {
    const records: GroupDay[] = [];
    for (let date = new Date("2026-11-01T00:00:00Z"); date <= new Date("2026-11-26T00:00:00Z"); date.setUTCDate(date.getUTCDate() + 1)) {
      const day = date.toISOString().slice(0, 10);
      if (isWorkingDay(day)) records.push({ day, confirmed: true, statuses: { a: "ABSENT", b: "ABSENT" } });
    }
    expect(groupAbsenceStreak("2026-11-19", "2026-11-01", ["a", "b"], records)).toBe(15);
    expect(groupAbsenceStreak("2026-11-26", "2026-11-01", ["a", "b"], records)).toBe(20);
    expect([14, 15, 16, 20, 25, 20.5].map(isEscalationDay)).toEqual([false, true, false, true, true, false]);
    const last = records.at(-1)!;
    last.statuses = { a: "PRESENT", b: "ABSENT" };
    expect(groupAbsenceStreak(last.day, "2026-11-01", ["a", "b"], records)).toBe(0);
    last.statuses = { a: "ABSENT" };
    expect(groupAbsenceStreak(last.day, "2026-11-01", ["a", "b"], records)).toBe(0);
    last.statuses = { a: "ABSENT", b: "ABSENT" }; last.confirmed = false;
    expect(groupAbsenceStreak(last.day, "2026-11-01", ["a", "b"], records)).toBe(0);
    expect(groupAbsenceStreak("2026-11-28", "2026-11-01", ["a"], records)).toBe(0);
    expect(groupAbsenceStreak(last.day, "invalid", ["a"], records)).toBe(0);
    expect(groupAbsenceStreak(last.day, "2026-11-01", [], records)).toBe(0);
    expect(groupAbsenceStreak("2026-11-01", "2026-11-02", ["a"], records)).toBe(0);
  });
});
