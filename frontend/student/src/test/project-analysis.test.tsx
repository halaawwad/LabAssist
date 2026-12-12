import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ProjectAnalysis } from "@/components/ProjectAnalysis";
const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  web: { authorizedRequest: vi.fn() },
  client: {
    parts: vi.fn(),
    categories: vi.fn(),
    part: vi.fn(),
    variants: vi.fn(),
    shopPrices: vi.fn(),
    resolveComponent: vi.fn(),
  },
}));
// Keep the mocked session client stable across renders, matching production webClient caching.
mocks.web = { authorizedRequest: mocks.request };
vi.mock("../../../../shared/auth/web-session", () => ({
  webClient: () => mocks.web,
}));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }));
vi.mock("@/lib/market/session", () => ({ useMarketClient: () => mocks.client }));
vi.mock("@/components/ComponentPreview", () => ({
  ComponentPreview: ({ model }: { model: string }) => (
    <span data-testid="generated-preview">{model}</span>
  ),
}));
vi.mock("@/lib/lab/usePartPreviews", () => ({ usePartPreviews: () => ({}) }));
vi.mock("@/components/market/CatalogPartDialog", () => ({
  CatalogPartDialog: ({ partKey }: { partKey: string | null }) =>
    partKey ? <div>Details {partKey}</div> : null,
}));

describe("project analysis BOM", () => {
  it("reviews prices, edits and saves catalog and missing requirements", async () => {
    const board = { key: "board", nameEn: "Board", nameAr: "Board", categoryId: "control" };
    mocks.client.parts.mockResolvedValue({ items: [board], nextCursor: null });
    mocks.client.categories.mockResolvedValue({
      items: [{ id: "control", nameEn: "Controllers", nameAr: "Controllers" }],
    });
    mocks.client.part.mockResolvedValue(board);
    mocks.client.variants.mockResolvedValue({
      items: [{ id: "variant", exact: true, manufacturer: "Maker", modelNumber: "M" }],
      nextCursor: null,
    });
    mocks.client.shopPrices.mockResolvedValue({
      localShops: [
        {
          shop: "TECHNOLAB",
          priceStatus: "PRICE_FOUND",
          price: "10.00",
          currency: "ILS",
          availability: "IN_STOCK",
          stale: true,
          offerId: "offer",
          observedAt: "2026-11-28T00:00:00Z",
          lastSuccessfulCheck: "2026-11-28T00:00:00Z",
          sourceUrl: "https://example.com/board",
        },
      ],
      globalFallbackEligible: false,
      globalReference: null,
    });
    const analysis = {
      language: "en" as const,
      summary: "Irrigation",
      parts: [{ key: "board", name: "Board", quantity: 1, role: "Control", reason: "Automation" }],
      missing: [{ name: "Solar panel", quantity: 1, role: "Power", reason: "Supply" }],
      dropped: 0,
    };
    mocks.request.mockImplementation(async (path: string) =>
      path === "/projects/project-1/analysis-draft"
        ? { description: "", exists: false }
        : path === "/projects/project-1/analyses"
          ? []
          : path === "/project-analysis/projects/project-1"
            ? {
                id: "analysis-1",
                title: "Irrigation",
                description: "Watering",
                createdAt: "2026-11-28T00:00:00Z",
                reused: false,
                snapshot: { result: analysis, data: {}, estimates: {} },
              }
            : path.endsWith("/bom")
              ? []
              : path === "/project-analysis/price-estimates"
                ? {
                    estimates: [
                      {
                        id: "missing:Solar panel",
                        low: 20,
                        high: 40,
                        currency: "ILS",
                        estimatedAt: "2026-11-28T00:00:00Z",
                      },
                    ],
                  }
                : path === "/project-analysis"
                  ? analysis
                  : { saved: 2 },
    );
    const reloadFinance = vi.fn().mockResolvedValue(null);
    render(
      <ProjectAnalysis
        projectId="project-1"
        finance={{
          data: {
            projectId: "project-1",
            budget: {
              currency: "ILS",
              amount: "0",
              spent: "0",
              remaining: "0",
              estimatedKnown: "0",
              unpricedItems: 0,
              revision: 0,
            },
            readOnly: false,
            bom: [],
            expenses: [],
          },
          error: null,
          loading: false,
          saving: false,
          reload: reloadFinance,
          save: vi.fn(),
          assistantRequest: vi.fn(),
        }}
      />,
    );
    fireEvent.change(screen.getByLabelText(/What would you like/), {
      target: { value: "Watering" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Suggest components/ }));
    await screen.findByText(/Technolab/);
    await screen.findByText(/AI estimate.*unverified/);
    fireEvent.change(screen.getByLabelText("Quantity Board"), { target: { value: "3" } });
    expect(screen.getByText(/Stored local reference prices: 30.00 ILS/)).toBeTruthy();
    expect(screen.getAllByText(/Combined project cost: 50.00 - 70.00 ILS/)[0]).toBeTruthy();
    expect(screen.getByRole("link", { name: "Technolab" })).toHaveAttribute(
      "href",
      "https://example.com/board",
    );
    expect(screen.getByText(/Last checked:.*Stale price/)).toBeTruthy();
    expect(screen.getByText(/Unverified AI estimates: 20.00/)).toBeTruthy();
    const requestsBeforeDetails = mocks.request.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Show component details Board" }));
    expect(mocks.request.mock.calls.length).toBe(requestsBeforeDetails);
    expect(screen.getByText(/Controls|Automation/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show component details Solar panel" }));
    expect(screen.queryByText(/Automation/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show component details Board" }));
    fireEvent.click(screen.getByRole("button", { name: "View in Catalog" }));
    expect(screen.getByText("Details board")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save confirmed list to BOM" }));
    await waitFor(() =>
      expect(mocks.request).toHaveBeenCalledWith("/projects/project-1/bom/suggestions", "POST", {
        items: [
          {
            catalogKey: "board",
            name: "Board",
            quantity: 3,
            role: "Control",
            reason: "Automation",
          },
          { name: "Solar panel", quantity: 1, role: "Power", reason: "Supply" },
        ],
      }),
    );
    await waitFor(() => expect(reloadFinance).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Remove Solar panel" }));
    expect(screen.getAllByText(/Combined project cost: 30.00 ILS/)[0]).toBeTruthy();
  });
  it("uses a persisted generated model for a matching missing recommendation without generation", async () => {
    const id = "generated-fan";
    const part = {
      key: id,
      nameEn: "ventilation fan",
      nameAr: "ventilation fan",
      categoryId: "actuators",
      generated: {
        id,
        name: "ventilation fan",
        category: "Actuators",
        w: 4,
        d: 4,
        h: 0.4,
        color: "#336655",
        vMax: 12,
        draw: 0,
        pins: [],
      },
    };
    mocks.client.parts.mockResolvedValue({ items: [part], nextCursor: null });
    mocks.client.categories.mockResolvedValue({ items: [], nextCursor: null });
    mocks.client.part.mockResolvedValue(part);
    mocks.client.resolveComponent.mockClear();
    mocks.request.mockClear();
    mocks.request.mockImplementation(async (path: string) =>
      path === "/project-analysis"
        ? {
            language: "en",
            summary: "Test",
            parts: [],
            missing: [{ name: "ventilation fan", quantity: 1, role: "Cooling", reason: "Airflow" }],
            dropped: 0,
          }
        : path.includes("price-estimates/stored")
          ? {
              estimate: {
                id: "catalog:generated-fan",
                low: 10,
                high: 20,
                currency: "ILS",
                estimatedAt: "2026-11-28T00:00:00Z",
              },
            }
          : path === "/project-analysis/price-estimates"
            ? { estimates: [] }
            : [],
    );
    render(<ProjectAnalysis />);
    fireEvent.change(screen.getByLabelText(/What would you like/), {
      target: { value: "Cooling" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Suggest components/ }));
    expect(await screen.findByTestId("generated-preview")).toHaveTextContent(id);
    expect(screen.getByText(/Approximate model; pinout unverified/)).toBeVisible();
    expect(await screen.findByText(/10.00 - 20.00 ILS \/ unit/)).toBeVisible();
    expect(mocks.client.resolveComponent).not.toHaveBeenCalled();
    expect(
      mocks.request.mock.calls.filter(([path]) => path === "/project-analysis/price-estimates"),
    ).toHaveLength(0);
  });
  it("edits and removes a saved requirement with its revision", async () => {
    mocks.client.parts.mockResolvedValue({ items: [], nextCursor: null });
    mocks.client.categories.mockResolvedValue({ items: [], nextCursor: null });
    mocks.request.mockImplementation(async (path: string, method?: string) =>
      method === "PATCH"
        ? { id: "item" }
        : path.endsWith("/bom")
          ? [{ id: "item", name: "Pump", catalogKey: null, quantity: 2, revision: 4 }]
          : {},
    );
    render(<ProjectAnalysis projectId="project-2" />);
    await screen.findByRole("button", { name: "Increase Pump" });
    fireEvent.click(screen.getByRole("button", { name: "Increase Pump" }));
    await waitFor(() =>
      expect(mocks.request).toHaveBeenCalledWith(
        "/projects/project-2/bom/item/suggestion",
        "PATCH",
        { expectedRevision: 4, quantity: 3 },
      ),
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Remove saved Pump" })).not.toBeDisabled(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove saved Pump" }));
    await waitFor(() =>
      expect(mocks.request).toHaveBeenCalledWith(
        "/projects/project-2/bom/item/suggestion",
        "PATCH",
        { expectedRevision: 4, remove: true },
      ),
    );
  });

  it("offers a retry when the estimate request fails", async () => {
    mocks.client.parts.mockResolvedValue({ items: [], nextCursor: null });
    mocks.client.categories.mockResolvedValue({ items: [], nextCursor: null });
    let attempts = 0;
    mocks.request.mockImplementation(async (path: string) => {
      if (path === "/project-analysis")
        return {
          language: "en",
          summary: "Test",
          parts: [],
          missing: [{ name: "Solar panel", quantity: 1, role: "Power", reason: "Needed" }],
          dropped: 0,
        };
      if (path === "/project-analysis/price-estimates") {
        if (++attempts === 1) throw Error("offline");
        return {
          estimates: [
            {
              id: "missing:Solar panel",
              low: 25,
              high: 25,
              currency: "ILS",
              estimatedAt: "2026-11-28T00:00:00Z",
            },
          ],
        };
      }
      return [];
    });
    render(<ProjectAnalysis />);
    fireEvent.change(screen.getByLabelText(/What would you like/), { target: { value: "Solar" } });
    fireEvent.click(screen.getByRole("button", { name: /Suggest components/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
    await screen.findByText(/AI estimate.*unverified/);
    expect(screen.getAllByText(/Combined project cost: 25.00 ILS/)[0]).toBeTruthy();
    expect(attempts).toBe(2);
  });
});
