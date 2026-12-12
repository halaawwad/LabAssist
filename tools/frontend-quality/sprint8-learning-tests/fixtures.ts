import type {
  LearningLesson,
  LearningPlanState,
  LearningPlanTask,
  LearningPlanView,
  LessonDiagram,
} from "../../../shared/contracts/learning-hub";

const person = { id: "p1", fullName: "Student A" };
export const task = (id: string, week: number, extra: Partial<LearningPlanTask> = {}): LearningPlanTask => ({
  id,
  key: id.toUpperCase(),
  week,
  title: `Task ${id}`,
  description: "",
  category: "HARDWARE",
  dependsOn: [],
  estimatedHours: 2,
  learningFocus: "",
  sourceRefs: [],
  status: "TODO",
  completedAt: null,
  completedBy: null,
  overdue: false,
  ...extra,
});
export const planView = (tasks: LearningPlanTask[]): LearningPlanView => ({
  id: "plan1",
  status: "APPROVED",
  summary: "Plan",
  startsOn: "2026-12-01",
  endsOn: "2026-12-21",
  revision: 3,
  currentWeek: 2,
  weeks: [1, 2, 3].map((w) => ({
    week: w,
    startsOn: `2026-12-0${w}`,
    endsOn: `2026-12-1${w}`,
    goal: `Objective of week ${w}`,
    milestone: `Milestone ${w}`,
  })),
  tasks,
  sources: [
    { id: "catalog:esp32", type: "catalog", title: "ESP32 module" },
    { id: "datasheet:esp32:1", type: "datasheet", title: "ESP32 datasheet (Espressif)", url: "https://docs.example.org/esp32.pdf" },
  ],
  warnings: [],
  messages: [],
  reschedule: null,
  progress: {
    today: "2026-12-12",
    currentWeek: 2,
    weekCount: 3,
    total: tasks.length,
    completed: tasks.filter((t) => t.status === "DONE").length,
    remaining: 1,
    overdue: tasks.filter((t) => t.overdue).length,
    percent: 30,
    daysRemaining: 9,
    weeksRemaining: 2,
    weekly: [10, 30],
  },
  approvedBy: person,
  approvedAt: "2026-12-01T10:00:00.000Z",
  updatedBy: person,
  updatedAt: "2026-12-01T10:00:00.000Z",
});
export const planState = (view: LearningPlanView): LearningPlanState => ({
  approved: view,
  draft: null,
  ai: { available: true, reason: null, provider: "mock", model: "mock" },
  requirements: { adopted: true, semester: true, archived: false },
});

export const wiringDiagram = (evidence: "verified" | "illustrative"): LessonDiagram => ({
  kind: "wiring",
  title: evidence === "verified" ? "Verified data line" : "Example relay line",
  caption: "Signal from sensor to controller",
  evidence,
  nodes: [
    { id: "mcu", label: "ESP32", role: "controller", pins: [{ id: "io", label: evidence === "verified" ? "GPIO4" : "GPIO_x" }, { id: "gnd", label: "GND" }] },
    { id: "s", label: "Sensor", role: "sensor", pins: [{ id: "out", label: "OUT" }, { id: "gnd", label: "GND" }] },
  ],
  edges: [
    { from: "s.out", to: "mcu.io", label: "data", color: "yellow", style: "solid", arrow: true },
    { from: "s.gnd", to: "mcu.gnd", color: "black", style: "solid", arrow: false },
  ],
  signals: [],
  legend: [{ color: "yellow", label: "Signal" }, { color: "black", label: "Ground" }],
  sourceRefs: [],
});

export const richLesson = (): LearningLesson => ({
  id: "l1",
  topicKey: "wiring-0123456789abcdef",
  title: "Wiring the ESP32 module",
  content: {
    overview: "Connect the sensor to the controller.",
    sections: [{ kind: "WIRING", heading: "Connections", body: "Ground first.", code: "", sourceRefs: ["catalog:esp32", "guide:esp32:pins"] }],
    keyPoints: ["Common ground"],
    topicKind: "wiring",
    parts: [{ key: "esp32", name: "ESP32 module" }],
    pins: [{ pin: "GPIO4", function: "Digital input", sourceRefs: [] }],
    wiring: { evidence: "illustrative", rows: [{ from: "Sensor OUT", to: "ESP32 GPIO_x", wire: "yellow", note: "" }], sourceRefs: [] },
    steps: ["Connect GND", "Connect OUT"],
    testCode: { language: "cpp", code: "Serial.println(1);", expectedOutput: "1" },
    mistakes: ["No common ground"],
    safety: ["Unplug power before rewiring"],
    checklist: ["GND connected", "OUT connected"],
    checks: [{ question: "Which wire is ground?", options: ["Red", "Black"], answer: 1, explanation: "Black is ground." }],
    resources: ["datasheet:esp32:1"],
    diagrams: [wiringDiagram("verified"), wiringDiagram("illustrative")],
  },
  sources: [
    { id: "catalog:esp32", type: "catalog", title: "ESP32 module" },
    { id: "guide:esp32:pins", type: "guide", title: "ESP32 module pin definitions" },
    { id: "datasheet:esp32:1", type: "datasheet", title: "ESP32 datasheet (Espressif)", url: "https://docs.example.org/esp32.pdf" },
  ],
  generatedAt: "2026-12-12T10:00:00.000Z",
  requestedBy: person,
});
export const legacyLesson = (): LearningLesson => ({
  ...richLesson(),
  id: "l0",
  content: { overview: "Saved before visuals", sections: [{ kind: "CONCEPT", heading: "Old", body: "Old body", code: "", sourceRefs: ["catalog:esp32"] }], keyPoints: [] },
});
