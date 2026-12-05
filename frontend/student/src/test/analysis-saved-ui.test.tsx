import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { ProjectAnalysis } from "@/components/ProjectAnalysis";
const mock = vi.hoisted(() => {
  const result = {
    language: "en",
    summary: "Ventilation",
    parts: [],
    missing: [{ name: "Fan", quantity: 1, role: "Cooling", reason: "Airflow" }],
    dropped: 0,
  };
  return { result, request: vi.fn(), resolve: vi.fn() };
});
const market = {
  parts: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
  categories: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
  resolveComponent: mock.resolve,
};
const session = { authorizedRequest: mock.request };
vi.mock("../../../../shared/auth/web-session", () => ({ webClient: () => session }));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }));
vi.mock("@/lib/market/session", () => ({ useMarketClient: () => market }));
vi.mock("@/lib/lab/usePartPreviews", () => ({ usePartPreviews: () => ({}) }));
vi.mock("@/components/market/CatalogPartDialog", () => ({ CatalogPartDialog: () => null }));
vi.mock("@/components/ComponentSuggestionCard", () => ({
  ComponentSuggestionCard: ({
    part,
    missingAction,
  }: {
    part: { name: string };
    missingAction?: ReactNode;
  }) => (
    <div data-testid="card">
      {part.name}
      {missingAction}
    </div>
  ),
}));

it("opens saved cards without AI and prevents duplicate generation while loading", async () => {
  mock.request.mockImplementation(async (path: string, method = "GET") => {
    if (path.endsWith("/analysis-draft") && method === "GET") return { description: "Draft" };
    if (path.endsWith("/analyses") && method === "GET")
      return [
        {
          id: "a",
          title: "Saved fan",
          description: "Fan project",
          createdAt: "2026-12-04",
          snapshot: { result: mock.result, data: {}, estimates: {} },
        },
      ];
    if (path.endsWith("/bom")) return [];
    return {};
  });
  let reject!: (error: Error) => void;
  mock.resolve.mockReturnValue(
    new Promise((_resolve, rejectPromise) => {
      reject = rejectPromise;
    }),
  );
  render(<ProjectAnalysis projectId="project-1" />);
  fireEvent.click(await screen.findByText(/Saved fan/));
  expect(screen.getByDisplayValue("Fan project")).toBeTruthy();
  const button = screen.getByRole("button", { name: "Find or generate catalog component" });
  fireEvent.click(button);
  fireEvent.click(button);
  expect(mock.resolve).toHaveBeenCalledTimes(1);
  expect(screen.getByText("Generating component...")).toBeTruthy();
  expect(
    mock.request.mock.calls.some(
      (call) => call[0] === "/project-analysis" || call[0] === "/project-analysis/price-estimates",
    ),
  ).toBe(false);
  reject(new Error("Generation failed"));
  await waitFor(() => expect(screen.getByText("Generation failed")).toBeTruthy());
  expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
});
