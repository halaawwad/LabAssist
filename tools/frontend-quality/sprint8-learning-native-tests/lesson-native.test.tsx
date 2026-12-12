import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { legacyLesson, planState, planView, richLesson, task } from "../sprint8-learning-tests/fixtures";

/** Sprint 8 acceptance feedback (mobile parity): weekly accordion, topic cards, lesson screen, SVG diagrams. */
type Call = { path: string; method: string };
const state: { calls: Call[]; handle: (path: string, method: string) => unknown; pushed: string[] } = { calls: [], handle: () => null, pushed: [] };
vi.mock("@/features/auth/client", () => ({
  authClient: {
    authorizedRequest: async (path: string, method = "GET") => {
      state.calls.push({ path, method });
      const value = state.handle(path, method);
      if (value instanceof Error) throw value;
      return structuredClone(value);
    },
  },
}));
vi.mock("@/i18n", () => ({ useLanguage: () => ({ language: "en", isRTL: false }) }));
vi.mock("@/theme", () => ({ colors: new Proxy({}, { get: () => "#000" }) }));
vi.mock("@/native/router", () => ({ router: { push: (href: string) => state.pushed.push(href) } }));
vi.mock("react-native", async (original) => ({ ...(await original<any>()), Linking: { openURL: vi.fn() } }));
vi.mock("react-native-svg", () => {
  const el = (tag: string) => ({ children, ...props }: any) => {
    const Tag = tag as any;
    const attrs = Object.fromEntries(Object.entries(props).filter(([, v]) => typeof v !== "object"));
    return <Tag {...attrs}>{children}</Tag>;
  };
  return { default: el("svg"), Circle: el("circle"), Path: el("path"), Rect: el("rect"), Text: el("text") };
});
vi.mock("@/components", () => ({
  Button: ({ title, onPress, disabled }: any) => (
    <button disabled={disabled} onClick={onPress}>
      {title}
    </button>
  ),
  AppText: ({ children, accessibilityRole, testID }: any) => (
    <span role={accessibilityRole} data-testid={testID}>
      {children}
    </span>
  ),
  ProgressBar: ({ value }: any) => <span role="progressbar" aria-valuenow={value} />,
}));
vi.mock("@/components/TouchTarget", () => ({
  TouchTarget: ({ children, onPress, disabled, accessibilityLabel, accessibilityRole, accessibilityState }: any) => (
    <button
      aria-label={accessibilityLabel}
      role={accessibilityRole === "checkbox" || accessibilityRole === "radio" ? accessibilityRole : undefined}
      aria-checked={accessibilityState?.checked}
      aria-expanded={accessibilityState?.expanded}
      disabled={disabled}
      onClick={onPress}
    >
      {children}
    </button>
  ),
}));
vi.mock("@/components/MobileKit", () => ({
  useCopy: () => (en: string) => en,
  Panel: ({ children, title }: any) => (
    <section>
      {title && <h3>{title}</h3>}
      {children}
    </section>
  ),
  Field: ({ label, value, onChangeText }: any) => <input aria-label={label} value={value} onChange={(e) => onChangeText(e.target.value)} />,
  Chips: ({ options, onChange }: any) => (
    <div>
      {options.map((o: any) => (
        <button key={o.id} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  ),
  kit: { wrap: {}, row: {}, grow: {}, stack: {}, badge: {}, error: {} },
}));

const { LearningPlanPanel } = await import("../../../mobile/src/features/student/LearningPlanPanel");
const { LessonScreen } = await import("../../../mobile/src/features/student/TaskLearningPanel");
const { MarkdownNative, MentorChecklistNative } = await import("../../../mobile/src/features/student/MarkdownNative");

const KEY = "wiring-0123456789abcdef";
const notFound = () => Object.assign(new Error("not found"), { status: 404 });
const posts = () => state.calls.filter((c) => c.method === "POST");
const plan = planView([task("t1", 1, { status: "DONE" }), task("t2", 1, { overdue: true }), task("t3", 2, { sourceRefs: ["datasheet:esp32:1"] })]);

beforeEach(() => {
  state.calls = [];
  state.pushed = [];
  state.handle = (path) =>
    path.endsWith("/plan")
      ? planState(plan)
      : path.endsWith("/topics")
        ? { taskId: "t3", topics: [{ key: KEY, kind: "wiring", title: "Wiring the ESP32 module", titleAr: null, lesson: "READY", partKey: "esp32" }], ai: { available: true, reason: null } }
        : null;
});
afterEach(cleanup);

describe("mobile weekly plan accordion", () => {
  it("collapses weeks, summarises them and opens topics from an expanded week", async () => {
    const onOpenLesson = vi.fn();
    render(<LearningPlanPanel workspaceId="w1" archived={false} onOpenLesson={onOpenLesson} />);
    const week1 = await screen.findByRole("button", { name: "Week 1" });
    expect(week1).toHaveAttribute("aria-expanded", "false");
    expect(within(week1).getByText("Objective of week 1")).toBeInTheDocument();
    expect(within(week1).getByText(/1 overdue/)).toBeInTheDocument();
    expect(within(week1).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");
    expect(within(screen.getByRole("button", { name: "Week 2" })).getByText("Now")).toBeInTheDocument();
    expect(screen.queryByText(/Task t3/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Week 2" }));
    expect(await screen.findByText(/Task t3/)).toBeInTheDocument();
    expect(screen.getByText(/Sources: ESP32 datasheet \(Espressif\) · Datasheet/)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("[datasheet:");
    fireEvent.click(await screen.findByRole("button", { name: "Open lesson" }));
    expect(onOpenLesson).toHaveBeenCalledWith({ topicKey: KEY, taskId: "t3", week: 2 });
  });

  it("keeps the week the student came back to expanded", async () => {
    render(<LearningPlanPanel workspaceId="w1" archived={false} focus={{ week: 2, taskId: "t3" }} onOpenLesson={() => {}} />);
    expect(await screen.findByRole("button", { name: "Week 2" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: "Week 1" })).toHaveAttribute("aria-expanded", "false");
  });
});

describe("mobile lesson screen", () => {
  it("opens a stored lesson without generation and renders diagrams, tables and actions", async () => {
    state.handle = () => ({ topicKey: KEY, status: "READY", lesson: richLesson(), errorCode: null });
    const onBack = vi.fn();
    const onAskMentor = vi.fn();
    render(<LessonScreen workspaceId="w1" context={{ topicKey: KEY, taskId: "t3", week: 2 }} archived={false} onBack={onBack} onAskMentor={onAskMentor} />);
    expect(await screen.findByText("Wiring the ESP32 module", { selector: "span" })).toBeInTheDocument();
    expect(posts()).toHaveLength(0);
    expect(document.querySelectorAll("svg")).toHaveLength(2);
    expect(screen.getByTestId("evidence-verified")).toHaveTextContent(/^Verified wiring/);
    expect(screen.getByTestId("evidence-illustrative")).toHaveTextContent(/not verified wiring/);
    expect(screen.getByTestId("wiring-illustrative")).toBeInTheDocument();
    expect([...document.querySelectorAll("text")].map((t) => t.textContent)).toEqual(expect.arrayContaining(["GPIO4", "GPIO_x", "data"]));
    const item = screen.getByRole("checkbox", { name: /GND connected/ });
    fireEvent.click(item);
    expect(item).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("radio", { name: /Black/ }));
    expect(screen.getByText(/Correct\./)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\[(catalog|guide|datasheet):/);
    fireEvent.click(screen.getByText(/Ask the AI Mentor/));
    expect(onAskMentor).toHaveBeenCalledWith({ taskId: "t3", title: "Wiring the ESP32 module" });
    fireEvent.click(screen.getByText(/Open in 3D Lab: ESP32 module/));
    expect(state.pushed).toEqual(["/native/student/lab"]);
    fireEvent.click(screen.getByText("Back to the plan"));
    expect(onBack).toHaveBeenCalled();
  });

  it("generates a missing lesson once, and never retries a failed one automatically", async () => {
    state.handle = (_p, method) => (method === "POST" ? { topicKey: KEY, status: "READY", lesson: richLesson(), errorCode: null } : notFound());
    render(<LessonScreen workspaceId="w1" context={{ topicKey: KEY, taskId: "t3" }} archived={false} onBack={() => {}} onAskMentor={() => {}} />);
    expect(await screen.findByText("Step by step")).toBeInTheDocument();
    expect(posts()).toHaveLength(1);
    cleanup();
    state.calls = [];
    state.handle = (_p, method) =>
      method === "POST" ? { topicKey: KEY, status: "READY", lesson: richLesson(), errorCode: null } : { topicKey: KEY, status: "FAILED", lesson: null, errorCode: "x" };
    render(<LessonScreen workspaceId="w1" context={{ topicKey: KEY, taskId: "t3" }} archived={false} onBack={() => {}} onAskMentor={() => {}} />);
    expect(await screen.findByText("The lesson could not be prepared.")).toBeInTheDocument();
    expect(posts()).toHaveLength(0);
    fireEvent.click(screen.getByText("Try again"));
    expect(await screen.findByText("Step by step")).toBeInTheDocument();
    expect(posts()).toHaveLength(1);
  });

  it("shows older saved lessons as they were saved", async () => {
    state.handle = () => ({ topicKey: KEY, status: "READY", lesson: legacyLesson(), errorCode: null });
    render(<LessonScreen workspaceId="w1" context={{ topicKey: KEY }} archived={false} onBack={() => {}} onAskMentor={() => {}} />);
    expect(await screen.findByText(/saved before visual explanations were added/)).toBeInTheDocument();
    expect(screen.getByText("Old body")).toBeInTheDocument();
    expect(posts()).toHaveLength(0);
  });
});

describe("mobile mentor answers", () => {
  it("renders safe Markdown structure without raw markers and keeps code intact", () => {
    render(<MarkdownNative text={"### الفكرة\n**مهم** استخدم `GPIO`\n\n- أولًا\n- ثانيًا\n\n| Pin | الوظيفة |\n|---|---|\n| SIG | إشارة |\n\n```cpp\nvoid loop() {\n  read();\n}\n```\n<b>x</b>"} />);
    expect(screen.getByRole("header")).toHaveTextContent("الفكرة");
    expect(screen.getAllByText("• ", { exact: false })).toHaveLength(2);
    expect(screen.getByText("SIG")).toBeInTheDocument();
    expect(document.body.textContent).toContain("  read();");
    expect(document.body.textContent).not.toMatch(/###|\*\*|```/);
    expect(document.querySelector("b")).toBeNull();
  });

  it("offers a tickable practice checklist", () => {
    render(<MentorChecklistNative items={["افصل الطاقة"]} title="Practice checklist" />);
    const box = screen.getByRole("checkbox");
    fireEvent.click(box);
    expect(box).toHaveAttribute("aria-checked", "true");
  });
});
