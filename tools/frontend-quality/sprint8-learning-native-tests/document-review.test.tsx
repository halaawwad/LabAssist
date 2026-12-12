import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
const calls = vi.hoisted(() => vi.fn());
vi.mock("@/features/auth/client", () => ({ authClient: { authorizedRequest: calls } }));
vi.mock("@/components", () => ({ AppText: ({ children, ...props }: any) => <span data-testid={props.testID} data-language={props.language} data-direction={props.style?.writingDirection}>{children}</span>, Button: ({ title, onPress }: any) => <button onClick={onPress}>{title}</button> }));
vi.mock("@/components/Disclosure", () => ({ Disclosure: ({ children }: any) => <div>{children}</div> }));
vi.mock("@/components/MobileKit", () => ({ kit: { stack: {} }, useCopy: () => (en: string) => en }));
vi.mock("@/components/TouchTarget", () => ({ TouchTarget: ({ children, onPress, accessibilityState }: any) => <button onClick={onPress} aria-expanded={accessibilityState.expanded}>{children}</button> }));
import { DocumentReviewNative } from "../../../mobile/src/native/reports/DocumentReviewNative";
afterEach(() => { cleanup(); calls.mockReset(); });
it.each(["FINAL", "PRESENTATION"] as const)("shows grouped %s review and opens only the selected finding", async (kind) => {
  const finding = (severity: string) => ({ id: severity, severity, category: "TECHNICAL", certainty: "NEEDS_CHECKING", basis: "TEXT", slideNumber: 2, issue: `Issue ${severity}`, quote: `Quote ${severity}`, whyItMatters: "Reason", howToAddress: "Action", sources: [{ title: "Project source" }] });
  calls.mockResolvedValue({ ai: { available: true }, workspace: {}, review: { findings: [finding("LOW"), finding("HIGH")], alignment: { status: "PARTIAL", explanation: "Alignment" }, summary: "Summary", requestedBy: { fullName: "Student" }, createdAt: "2026-01-01T00:00:00Z", coverage: {}, policy: { removedFindings: 0 } } });
  render(<DocumentReviewNative projectId="p1" kind={kind} />);
  await screen.findByText("Issue HIGH");
  expect(screen.getByText(/Student/)).toBeTruthy();
  expect(screen.queryByText("Quote HIGH")).toBeNull();
  const high = screen.getByRole("button", { name: /Issue HIGH/ });
  expect(high.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(high);
  expect(high.getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByText("Quote HIGH")).toBeTruthy();
  expect(screen.queryByText("Quote LOW")).toBeNull();
  expect(calls).toHaveBeenCalledTimes(1);
  expect(calls.mock.calls[0][1]).toBeUndefined();
});


it("renders Arabic feedback and English saved feedback in their own directions", async () => {
  calls.mockResolvedValue({ ai: { available: true }, workspace: {}, review: { findings: [], alignment: { status: "UNCERTAIN", explanation: "English alignment" }, summary: "راجع الجهد (voltage 5V).", requestedBy: { fullName: "Student" }, createdAt: "2026-01-01T00:00:00Z", coverage: {}, policy: { removedFindings: 0 } } });
  render(<DocumentReviewNative projectId="p1" kind="FINAL" />);
  await screen.findByText("Overall feedback");
  const arabic = document.querySelector('[data-direction="rtl"]')!;
  expect(arabic.textContent?.replace(/[\u2066\u2069]/g, "")).toBe("راجع الجهد (voltage 5V).");
  expect(arabic.textContent).toContain("\u20665V\u2069");
  expect(screen.getByText("English alignment").getAttribute("data-direction")).toBe("ltr");
  expect(screen.getByText("Overall feedback")).toBeTruthy();
  expect(calls).toHaveBeenCalledTimes(1);
});

it("passes the selected finding to mobile navigation without generating a review", async () => {
  calls.mockResolvedValue({ ai: { available: true }, workspace: {}, review: { stale: false, findings: [{ id: "f", severity: "MEDIUM", category: "TECHNICAL", certainty: "VERIFIED", basis: "AI", sectionTitle: "Results", slideNumber: 2, issue: "Issue", quote: "Exact quote", whyItMatters: "Reason", howToAddress: "Action", sources: [] }], alignment: { status: "ALIGNED", explanation: "Aligned" }, summary: "Summary", requestedBy: { fullName: "Student" }, createdAt: "2026-01-01T00:00:00Z", coverage: {}, policy: { removedFindings: 0 } } });
  const navigate = vi.fn();
  render(<DocumentReviewNative projectId="p1" kind="PRESENTATION" locate={() => "Slide 2 · Results"} onNavigate={navigate} />);
  fireEvent.click(await screen.findByRole("button", { name: /Issue/ }));
  expect(screen.getByText("Slide 2 · Results")).toBeTruthy();
  fireEvent.click(screen.getByText("Go to slide"));
  expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ id: "f", slideNumber: 2 }), false);
  expect(calls.mock.calls.every(call => call[1] !== "POST")).toBe(true);
});
