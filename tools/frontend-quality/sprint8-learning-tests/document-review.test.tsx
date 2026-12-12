import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => vi.fn());
vi.mock("../../../shared/auth/web-session", () => ({ webClient: () => ({ authorizedRequest: calls }) }));
vi.mock("@/components/ui/button", () => ({ Button: ({ children, ...props }: any) => <button {...props}>{children}</button> }));
vi.mock("@/components/ui/badge", () => ({ Badge: ({ children }: any) => <span>{children}</span> }));
vi.mock("@/components/ui/sheet", () => ({
  Sheet: ({ open, children }: any) => open ? <div>{children}</div> : null,
  SheetContent: ({ children, dir }: any) => <div dir={dir} data-testid="review-panel">{children}</div>, SheetHeader: ({ children }: any) => <div>{children}</div>,
  SheetTitle: ({ children }: any) => <h2>{children}</h2>, SheetDescription: ({ children }: any) => <p>{children}</p>,
}));
import { DocumentReviewPanel } from "../../../frontend/student/src/components/DocumentReviewPanel";

afterEach(() => { cleanup(); calls.mockReset(); });
it.each(["FINAL", "PRESENTATION"] as const)("groups saved %s feedback and expands details without making an AI request", async (kind) => {
  const finding = (severity: string) => ({ id: severity, severity, category: "TECHNICAL", certainty: "VERIFIED", basis: "TEXT", sectionTitle: "Intro", issue: `Issue ${severity}`, quote: `Quote ${severity}`, whyItMatters: "Reason", howToAddress: "Action", sources: [{ title: "Project source" }] });
  calls.mockResolvedValue({ ai: { available: true }, workspace: {}, review: { findings: [finding("LOW"), finding("HIGH"), finding("MEDIUM")], alignment: { status: "ALIGNED", explanation: "Aligned explanation" }, summary: "Review summary", requestedBy: { fullName: "Student" }, createdAt: "2026-01-01T00:00:00Z", coverage: {}, policy: { removedFindings: 0 } } });
  render(<DocumentReviewPanel projectId="p1" kind={kind} />);
  fireEvent.click(screen.getByTestId("ai-review-open"));
  const cards = await screen.findAllByTestId("ai-review-finding");
  expect(cards.map(card => within(card.querySelector("summary")!).getByText(/^Issue/).textContent)).toEqual(["Issue HIGH", "Issue MEDIUM", "Issue LOW"]);
  expect(cards.every(card => !(card as HTMLDetailsElement).open)).toBe(true);
  expect(screen.getByTestId("ai-review-summary").textContent).toContain("Student");
  const high = cards[0] as HTMLDetailsElement;
  high.open = true; fireEvent(high, new Event("toggle"));
  expect(high.open).toBe(true);
  expect(within(high).getByText("Quote HIGH")).toBeTruthy();
  expect(within(high).getByText("Project source")).toBeTruthy();
  expect(calls).toHaveBeenCalledTimes(1);
  expect(calls.mock.calls[0][1]).toBeUndefined();
});


it("isolates Arabic feedback from English labels and preserves an English quotation", async () => {
  const quote = "ESP32  relay\nuses 5 V";
  calls.mockResolvedValue({ ai: { available: true }, workspace: {}, review: { findings: [{ id: "a", severity: "HIGH", category: "TECHNICAL", certainty: "VERIFIED", basis: "AI", sectionTitle: "Methods", issue: "تحقق من الجهد (ESP32 5V).", quote, whyItMatters: "قد يؤثر على Relay.", howToAddress: "راجع الجهد (voltage).", sources: [{ id: "s", title: "ESP32 datasheet" }] }], alignment: { status: "PARTIAL", explanation: "راجع التصميم (design)." }, summary: "راجع مصدر الطاقة (power supply).", requestedBy: { fullName: "Student" }, createdAt: "2026-01-01T00:00:00Z", coverage: {}, policy: { removedFindings: 0 } } });
  render(<DocumentReviewPanel projectId="p1" kind="FINAL" />);
  fireEvent.click(screen.getByTestId("ai-review-open"));
  await screen.findByText("Overall feedback");
  const feedback = screen.getByText("Overall feedback").parentElement!.querySelector("p")!;
  expect(feedback.textContent).toBe("راجع مصدر الطاقة (power supply).");
  expect(feedback.getAttribute("dir")).toBe("rtl");
  expect(feedback.querySelectorAll('bdi[dir="ltr"]').length).toBeGreaterThan(0);
  expect(screen.getByTestId("review-panel").getAttribute("dir")).toBe("ltr");
  expect(screen.getByText("Overall feedback")).toBeTruthy();
  const card = screen.getByTestId("ai-review-finding") as HTMLDetailsElement;
  expect(card.open).toBe(false);
  const preview = card.querySelector("summary p")!;
  expect(preview.textContent).toBe("تحقق من الجهد (ESP32 5V).");
  expect(preview.getAttribute("dir")).toBe("rtl");
  expect(preview.querySelector("bdi")?.textContent).toBe("ESP32");
  card.open = true; fireEvent(card, new Event("toggle"));
  expect(within(card).getByText(quote, { normalizer: text => text }).getAttribute("dir")).toBe("ltr");
  expect(within(card).getByText("Original quote")).toBeTruthy();
  expect(calls).toHaveBeenCalledTimes(1);
});

it("returns from a finding to its resolved paragraph and preserves the expanded review", async () => {
  calls.mockResolvedValue({ ai: { available: true }, workspace: {}, review: { stale: false, findings: [{ id: "f", severity: "HIGH", category: "TECHNICAL", certainty: "VERIFIED", basis: "AI", sectionId: "method", sectionTitle: "Method", issue: "Issue", quote: "Exact quote", whyItMatters: "Reason", howToAddress: "Action", sources: [] }], alignment: { status: "ALIGNED", explanation: "Aligned" }, summary: "Summary", requestedBy: { fullName: "Student" }, createdAt: "2026-01-01T00:00:00Z", coverage: {}, policy: { removedFindings: 0 } } });
  const navigate = vi.fn();
  render(<DocumentReviewPanel projectId="p1" kind="FINAL" locate={() => "Section: Method · Paragraph 2"} onNavigate={navigate} />);
  fireEvent.click(screen.getByTestId("ai-review-open"));
  const card = await screen.findByTestId("ai-review-finding") as HTMLDetailsElement;
  expect(within(card).getByText("Section: Method · Paragraph 2")).toBeTruthy();
  card.open = true; fireEvent(card, new Event("toggle"));
  fireEvent.click(within(card).getByText("Go to issue"));
  expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ id: "f", quote: "Exact quote" }), false);
  fireEvent.click(screen.getByText("Back to AI Review"));
  expect((await screen.findByTestId("ai-review-finding") as HTMLDetailsElement).open).toBe(true);
  expect(calls.mock.calls.every(call => call[1] !== "POST")).toBe(true);
});
