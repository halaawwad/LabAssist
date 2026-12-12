import { reminderMessage, reminderSlots, taskTopics, topicKey, validateLesson } from "../../src/learning-hub/lesson-rules";
import { palestineParts, planProgress } from "../../src/learning-hub/plan-rules";

describe("Sprint 8 Batch 3 rules", () => {
  it("derives stable, deduplicated topics from a task", () => {
    const task = { title: "Wire the ESP32 module", description: "", category: "HARDWARE" as const, learningFocus: "GPIO basics; GPIO  basics، relay driving", sourceRefs: ["catalog:relay"] };
    const parts = [{ key: "esp32", name: "ESP32 module" }, { key: "relay", name: "Relay" }, { key: "servo", name: "Servo" }];
    const topics = taskTopics(task, parts);
    expect(topics.map((t) => t.title)).toEqual(["GPIO basics", "Relay driving", "ESP32 module: how it works", "Wiring the ESP32 module", "Relay: how it works", "Wiring the Relay"]);
    expect(taskTopics(task, parts)).toEqual(topics);
    expect(topicKey("concept", "GPIO  Basics")).toBe(topicKey("concept", "gpio basics"));
    expect(topics.every((t) => /^[a-z]+-[0-9a-f]{16}$/.test(t.key))).toBe(true);
    expect(taskTopics({ ...task, learningFocus: "", sourceRefs: [], title: "Write report" , category: "DOCUMENTATION" }, parts)).toEqual([expect.objectContaining({ title: "Documenting a hardware project", titleAr: "توثيق مشروع عتاد" })]);
  });

  it("validates lessons, drops unknown citations and masks unsourced values", () => {
    const ok = validateLesson({ overview: "Use 5 V", sections: [{ kind: "X", heading: "H", body: "Drive at 3.3V", code: "", sourceRefs: ["a", "zz"] }], keyPoints: [] }, { sourceIds: new Set(["a"]), sourceText: "supply 3.3 V" });
    expect(ok).toMatchObject({ overview: "Use [value: check the datasheet]", sections: [{ kind: "CONCEPT", heading: "H", body: "Drive at 3.3V", code: "", sourceRefs: ["a"] }], keyPoints: [] });
    // A lesson without model diagrams still stores one labelled conceptual illustration.
    expect(ok!.diagrams).toEqual([expect.objectContaining({ kind: "concept", evidence: "illustrative" })]);
    expect(validateLesson({ overview: "x", sections: [], keyPoints: [] }, { sourceIds: new Set(), sourceText: "" })).toBeNull();
    expect(validateLesson(null, { sourceIds: new Set(), sourceText: "" })).toBeNull();
  });

  it("schedules reminders only in the configured Palestine slots", () => {
    expect(reminderSlots({ weekday: 0, minutes: 479 })).toEqual([]);
    expect(reminderSlots({ weekday: 0, minutes: 480 })).toEqual(["MORNING"]);
    expect(reminderSlots({ weekday: 4, minutes: 719 })).toEqual(["MORNING"]);
    expect(reminderSlots({ weekday: 5, minutes: 480 })).toEqual([]);
    expect(reminderSlots({ weekday: 6, minutes: 1300 })).toEqual([]);
    expect(reminderSlots({ weekday: 2, minutes: 1260 })).toEqual([]);
    expect(reminderSlots({ weekday: 3, minutes: 1260 })).toEqual(["EVENING"]);
    expect(reminderSlots({ weekday: 4, minutes: 1439 })).toEqual(["EVENING"]);
    // Winter UTC+2 and summer UTC+3.
    expect(palestineParts(new Date("2026-12-13T06:00:00Z"))).toEqual({ date: "2026-12-13", weekday: 0, minutes: 480 });
    expect(palestineParts(new Date("2026-07-05T05:00:00Z"))).toEqual({ date: "2026-07-05", weekday: 0, minutes: 480 });
    const message = reminderMessage("MORNING", "Bot", [1, 2, 3, 4].map((i) => ({ key: `T${i}`, title: `Task ${i}`, overdue: i === 1 })));
    expect(message).toBe("Good morning! Today's tasks in “Bot”: T1 Task 1; T2 Task 2; T3 Task 3 (+1 more) · 1 overdue · صباح الخير! مهام اليوم في «Bot»: T1 Task 1; T2 Task 2; T3 Task 3 (+1 أخرى) · 1 متأخرة");
  });

  it("computes shared progress, overdue work and remaining time", () => {
    const weeks = [{ week: 1, startsOn: "2026-12-01", endsOn: "2026-12-07" }, { week: 2, startsOn: "2026-12-08", endsOn: "2026-12-14" }, { week: 3, startsOn: "2026-12-15", endsOn: "2026-12-21" }];
    const tasks = [
      { week: 1, status: "DONE" as const, completedOn: "2026-12-05" },
      { week: 1, status: "TODO" as const, completedOn: null },
      { week: 2, status: "DONE" as const, completedOn: "2026-12-09" },
      { week: 3, status: "IN_PROGRESS" as const, completedOn: null },
    ];
    expect(planProgress(weeks, tasks, "2026-12-10", "2026-12-21")).toEqual({
      today: "2026-12-10", currentWeek: 2, weekCount: 3, total: 4, completed: 2, remaining: 2, overdue: 1, percent: 50, daysRemaining: 11, weeksRemaining: 2, weekly: [25, 50],
    });
    expect(planProgress(weeks, [], "2026-12-30", "2026-12-21")).toMatchObject({ percent: 0, daysRemaining: 0, weeksRemaining: 0, currentWeek: 3 });
  });
});
