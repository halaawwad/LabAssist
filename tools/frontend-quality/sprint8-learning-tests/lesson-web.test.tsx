import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { legacyLesson, planState, planView, richLesson, task } from "./fixtures";

/** Sprint 8 acceptance feedback (web): weekly accordion, topic cards, dedicated lesson screen, diagrams, readable sources. */
type Call = { path: string; method: string };
const state: { calls: Call[]; handle: (path: string, method: string) => unknown } = { calls: [], handle: () => null };
vi.mock("../../../shared/auth/web-session", () => ({
  webClient: () => ({
    authorizedRequest: async (path: string, method = "GET") => {
      state.calls.push({ path, method });
      const value = state.handle(path, method);
      if (value instanceof Error) throw value;
      return structuredClone(value);
    },
  }),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, search, children }: any) => <a href={`${to}?add=${search?.add ?? ""}`}>{children}</a>,
}));

const { LearningPlan } = await import("../../../frontend/student/src/components/LearningPlan");
const { LessonScreen, TaskLearning } = await import("../../../frontend/student/src/components/TaskLearning");

const notFound = () => Object.assign(new Error("not found"), { status: 404 });
const KEY = "wiring-0123456789abcdef";
const topics = (lesson: string) => ({
  taskId: "t3",
  topics: [
    { key: KEY, kind: "wiring", title: "Wiring the ESP32 module", titleAr: "توصيل ESP32", lesson, partKey: "esp32" },
    { key: "concept-0123456789abcdef", kind: "concept", title: "GPIO basics", titleAr: null, lesson: "NONE", partKey: null },
  ],
  ai: { available: true, reason: null },
});
const posts = () => state.calls.filter((c) => c.method === "POST");
const plan = planView([
  task("t1", 1, { status: "DONE" }),
  task("t2", 1, { overdue: true }),
  task("t3", 2, { sourceRefs: ["datasheet:esp32:1", "catalog:relay_module"] }),
]);

beforeEach(() => {
  state.calls = [];
  state.handle = (path) => (path.endsWith("/plan") ? planState(plan) : path.endsWith("/topics") ? topics("READY") : null);
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const expand = (name: RegExp) => {
  const details = screen.getByLabelText(name, { selector: "details" }) as HTMLDetailsElement;
  details.open = true;
  fireEvent(details, new Event("toggle"));
  return details;
};

describe("weekly plan accordion", () => {
  it("collapses weeks by default and summarises dates, objective, progress and status", async () => {
    render(<LearningPlan workspaceId="w1" archived={false} ar={false} onOpenLesson={() => {}} />);
    const week1 = (await screen.findByLabelText("Week 1", { selector: "details" })) as HTMLDetailsElement;
    expect(week1.open).toBe(false);
    expect(within(week1).getByText("Objective of week 1")).toBeInTheDocument();
    expect(within(week1).getByText(/2026-12-01/)).toBeInTheDocument();
    expect(within(week1).getByText("1 overdue")).toBeInTheDocument();
    expect(within(week1).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");
    expect(within(screen.getByLabelText("Week 2", { selector: "details" })).getByText("Now")).toBeInTheDocument();
    // Tasks, milestones and topic loading happen only for an expanded week.
    expect(screen.queryByText(/Task t1/)).toBeNull();
    expect(state.calls.some((c) => c.path.endsWith("/topics"))).toBe(false);
  });

  it("reveals tasks with readable sources and opens a topic's lesson with its week and task", async () => {
    const onOpenLesson = vi.fn();
    render(<LearningPlan workspaceId="w1" archived={false} ar={false} onOpenLesson={onOpenLesson} />);
    await screen.findByLabelText("Week 2", { selector: "details" });
    expand(/Week 2/);
    expect(await screen.findByText(/Task t3/)).toBeInTheDocument();
    expect(screen.getByText("Milestone: Milestone 2")).toBeInTheDocument();
    expect(screen.getByText(/ESP32 datasheet \(Espressif\) · Datasheet · relay module · Component catalog/)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("[datasheet:");
    const open = await screen.findByRole("button", { name: "Open lesson: Wiring the ESP32 module" });
    expect(open).toHaveTextContent("Open lesson");
    expect(screen.getByRole("button", { name: "Start learning: GPIO basics" })).toHaveTextContent("Start learning");
    fireEvent.click(open);
    expect(onOpenLesson).toHaveBeenCalledWith({ topicKey: KEY, taskId: "t3", week: 2 });
    expect(posts()).toHaveLength(0);
  });

  it("restores the week and task the student came back from", async () => {
    render(<LearningPlan workspaceId="w1" archived={false} ar={false} focus={{ week: 2, taskId: "t3" }} onOpenLesson={() => {}} />);
    const week2 = (await screen.findByLabelText("Week 2", { selector: "details" })) as HTMLDetailsElement;
    expect(week2.open).toBe(true);
    expect((screen.getByLabelText("Week 1", { selector: "details" }) as HTMLDetailsElement).open).toBe(false);
    await screen.findByText(/Task t3/);
    await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalled());
  });
});

describe("topic cards", () => {
  it("blocks unprepared topics when AI is unavailable but keeps saved lessons open", async () => {
    state.handle = () => ({ ...topics("READY"), ai: { available: false, reason: "paid-requests-disabled" } });
    const onStart = vi.fn();
    render(<TaskLearning workspaceId="w1" taskId="t3" week={2} canStart archived={false} ar={false} onStart={onStart} onOpen={() => {}} />);
    expect(await screen.findByRole("button", { name: /Wiring the ESP32 module/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: /GPIO basics/ })).toBeDisabled();
    expect(screen.getByText(/Saved lessons still open/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Start task/ }));
    expect(onStart).toHaveBeenCalled();
  });
});

describe("dedicated lesson screen", () => {
  const renderScreen = (context: { topicKey: string; taskId?: string; week?: number }, extra: Partial<{ onBack: () => void; onAskMentor: (x: unknown) => void }> = {}) =>
    render(
      <LessonScreen
        workspaceId="w1"
        context={context}
        archived={false}
        ar={false}
        onBack={extra.onBack ?? (() => {})}
        onAskMentor={extra.onAskMentor ?? (() => {})}
      />,
    );

  it("opens a stored lesson without any generation request and renders every learning block", async () => {
    state.handle = () => ({ topicKey: KEY, status: "READY", lesson: richLesson(), errorCode: null });
    const onBack = vi.fn();
    const onAskMentor = vi.fn();
    renderScreen({ topicKey: KEY, taskId: "t3", week: 2 }, { onBack, onAskMentor });
    expect(await screen.findByRole("heading", { name: "Wiring the ESP32 module" })).toBeInTheDocument();
    expect(posts()).toHaveLength(0);
    const svgs = screen.getAllByRole("img");
    expect(svgs).toHaveLength(2);
    expect(svgs[0]!.getAttribute("aria-label")).toContain("Sensor OUT → ESP32 GPIO4 (data)");
    expect(screen.getByText(/^Verified wiring/)).toHaveAttribute("data-evidence", "verified");
    expect(screen.getAllByText(/Illustrative example — not verified wiring/)).toHaveLength(2);
    for (const text of ["Pins and their functions", "Wiring table", "Step by step", "Test code", "Common mistakes", "Safety", "Practice checklist", "Check your understanding (optional)", "Learn more"])
      expect(screen.getByRole("heading", { name: text })).toBeInTheDocument();
    expect(screen.getByText("Expected output")).toBeInTheDocument();
    const box = screen.getByRole("checkbox", { name: "GND connected" });
    fireEvent.click(box);
    expect(box).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: "Black" }));
    expect(screen.getByText("Correct.")).toBeInTheDocument();
    const links = screen.getAllByRole("link", { name: /ESP32 datasheet \(Espressif\)/ });
    expect(links[0]).toHaveAttribute("href", "https://docs.example.org/esp32.pdf");
    expect(screen.getAllByText(/ESP32 module pin definitions · Verified guide/).length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(/\[(catalog|guide|datasheet):/);
    fireEvent.click(screen.getByRole("button", { name: /Ask the AI Mentor/ }));
    expect(onAskMentor).toHaveBeenCalledWith({ taskId: "t3", title: "Wiring the ESP32 module" });
    fireEvent.click(screen.getByRole("button", { name: /Back to the plan/ }));
    expect(onBack).toHaveBeenCalled();
    expect(posts()).toHaveLength(0);
  });

  it("offers the existing 3D Lab only for parts it supports", async () => {
    const lesson = richLesson();
    lesson.content.parts = [{ key: "arduino-uno", name: "Arduino Uno" }, { key: "not-in-lab", name: "Mystery" }];
    state.handle = () => ({ topicKey: KEY, status: "READY", lesson, errorCode: null });
    renderScreen({ topicKey: KEY });
    expect(await screen.findByRole("link", { name: /Open in 3D Lab: Arduino Uno/ })).toHaveAttribute("href", "/lab?add=arduino-uno");
    expect(screen.queryByText(/Mystery/)).toBeNull();
  });

  it("generates a missing lesson exactly once when opened from a task", async () => {
    state.handle = (path, method) => (method === "POST" ? { topicKey: KEY, status: "READY", lesson: richLesson(), errorCode: null } : notFound());
    renderScreen({ topicKey: KEY, taskId: "t3", week: 2 });
    expect(await screen.findByRole("heading", { name: "Wiring the ESP32 module" })).toBeInTheDocument();
    expect(posts()).toEqual([{ path: `/learning-hub/workspaces/w1/plan/tasks/t3/topics/${KEY}/lesson`, method: "POST" }]);
  });

  it("waits for a lesson another member is preparing instead of starting a second generation", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let reads = 0;
    state.handle = () => (++reads < 2 ? { topicKey: KEY, status: "GENERATING", lesson: null, errorCode: null } : { topicKey: KEY, status: "READY", lesson: richLesson(), errorCode: null });
    renderScreen({ topicKey: KEY, taskId: "t3" });
    expect(await screen.findByText(/Another member is preparing this lesson/)).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3100);
    });
    expect(await screen.findByRole("heading", { name: "Wiring the ESP32 module" })).toBeInTheDocument();
    expect(posts()).toHaveLength(0);
  });

  it("never regenerates a failed lesson automatically; only an explicit retry does", async () => {
    state.handle = (path, method) =>
      method === "POST" ? { topicKey: KEY, status: "READY", lesson: richLesson(), errorCode: null } : { topicKey: KEY, status: "FAILED", lesson: null, errorCode: "ai-server-error" };
    renderScreen({ topicKey: KEY, taskId: "t3" });
    expect(await screen.findByText("The lesson could not be prepared.")).toBeInTheDocument();
    expect(posts()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(await screen.findByRole("heading", { name: "Wiring the ESP32 module" })).toBeInTheDocument();
    expect(posts()).toHaveLength(1);
  });

  it("opens saved lessons from the library read-only and keeps older lessons as saved", async () => {
    state.handle = () => notFound();
    renderScreen({ topicKey: KEY });
    expect(await screen.findByText("This lesson has not been prepared yet.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Try again/ })).toBeNull();
    expect(posts()).toHaveLength(0);
    cleanup();
    state.handle = () => ({ topicKey: KEY, status: "READY", lesson: legacyLesson(), errorCode: null });
    renderScreen({ topicKey: KEY, taskId: "t3" });
    expect(await screen.findByText(/saved before visual explanations were added/)).toBeInTheDocument();
    expect(screen.getByText("Old body")).toBeInTheDocument();
    expect(screen.queryAllByRole("img")).toHaveLength(0);
    expect(posts()).toHaveLength(0);
  });

  it("lays out Arabic lessons right-to-left while code and diagrams stay left-to-right", async () => {
    const lesson = richLesson();
    lesson.content.overview = "توصيل الحساس بالمتحكم (microcontroller) خطوة بخطوة.";
    state.handle = () => ({ topicKey: KEY, status: "READY", lesson, errorCode: null });
    renderScreen({ topicKey: KEY });
    const article = await screen.findByRole("article");
    expect(article).toHaveAttribute("dir", "rtl");
    expect(screen.getByText("Serial.println(1);").closest("pre")).toHaveAttribute("dir", "ltr");
    expect(screen.getAllByRole("img")[0]!.parentElement).toHaveAttribute("dir", "ltr");
    cleanup();
    state.handle = () => ({ topicKey: KEY, status: "READY", lesson: richLesson(), errorCode: null });
    renderScreen({ topicKey: KEY });
    expect(await screen.findByRole("article")).not.toHaveAttribute("dir");
  });

  it("renders in Arabic with Arabic labels", async () => {
    state.handle = () => ({ topicKey: KEY, status: "READY", lesson: richLesson(), errorCode: null });
    render(<LessonScreen workspaceId="w1" context={{ topicKey: KEY }} archived={false} ar onBack={() => {}} onAskMentor={() => {}} />);
    expect(await screen.findByRole("heading", { name: "خطوة بخطوة" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /العودة إلى الخطة/ })).toBeInTheDocument();
  });
});
