import { localDateTime, weeklyOccurrences, zonedTimeToInstant, zoneOffset } from "../../src/meetings/meeting-time";
import { validateMeetingUrl, validateWindow } from "../../src/meetings/meetings.module";

describe("meeting time rules (Asia/Hebron)", () => {
  it("keeps the local start time across the autumn daylight-saving change", () => {
    const start = zonedTimeToInstant("2025-10-14", "10:00");
    expect(zoneOffset(start)).toBe(3 * 3600000);
    const series = weeklyOccurrences(start, new Date(start.getTime() + 3600000), 3);
    expect(series.map((x) => localDateTime(x.startsAt))).toEqual([
      { date: "2025-10-14", time: "10:00" }, { date: "2025-10-21", time: "10:00" }, { date: "2025-10-28", time: "10:00" },
    ]);
    expect(series[2].startsAt.toISOString()).toBe("2025-10-28T08:00:00.000Z");
    expect(series.every((x) => x.endsAt.getTime() - x.startsAt.getTime() === 3600000)).toBe(true);
  });
  it("does not assume a fixed offset and crosses date boundaries correctly", () => {
    expect(zoneOffset(new Date("2025-01-15T12:00:00Z"))).toBe(2 * 3600000);
    expect(localDateTime(new Date("2025-01-15T22:30:00Z"))).toEqual({ date: "2025-01-16", time: "00:30" });
    expect(() => zonedTimeToInstant("2025-13-01", "10:00")).toThrow(RangeError);
    expect(() => zonedTimeToInstant("2025-02-30", "10:00")).toThrow(RangeError);
    expect(() => zonedTimeToInstant("bad", "10:00")).toThrow(RangeError);
  });
  it("validates meeting windows and Google Meet links", () => {
    const now = new Date("2026-01-01T10:00:00Z");
    expect(() => validateWindow(new Date("2026-01-02T10:00:00Z"), new Date("2026-01-02T09:00:00Z"), now)).toThrow(/end after/);
    expect(() => validateWindow(new Date("2026-01-02T10:00:00Z"), new Date("2026-01-02T19:00:00Z"), now)).toThrow(/8 hours/);
    expect(() => validateWindow(new Date("2026-01-01T09:00:00Z"), new Date("2026-01-01T09:30:00Z"), now)).toThrow(/future/);
    expect(() => validateWindow(new Date("2026-01-02T10:00:00Z"), new Date("2026-01-02T11:00:00Z"), now)).not.toThrow();
    expect(validateMeetingUrl("ONLINE", " https://meet.google.com/abc-defg-hij ")).toBe("https://meet.google.com/abc-defg-hij");
    expect(validateMeetingUrl("ONLINE", "")).toBeNull();
    expect(validateMeetingUrl("WORKSHOP", undefined)).toBeNull();
    expect(() => validateMeetingUrl("ONLINE", "http://meet.google.com/abc-defg-hij")).toThrow();
    expect(() => validateMeetingUrl("ONLINE", "https://meet.google.com.evil.io/abc-defg-hij")).toThrow();
    expect(() => validateMeetingUrl("SUPERVISOR_OFFICE", "https://meet.google.com/abc-defg-hij")).toThrow(/online/);
  });
});
