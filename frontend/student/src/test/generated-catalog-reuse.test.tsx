import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CatalogLibrary } from "@/components/market/CatalogLibrary";
import { CatalogPartDialog } from "@/components/market/CatalogPartDialog";
import { CATALOG_MAP } from "@/lib/lab/catalog";
import { createMarketClient, type MarketSession } from "@/lib/market/client";
import { loadGeneratedPart } from "@/lib/market/generatedParts";
import { MarketSessionProvider } from "@/lib/market/session";
import {
  formatDimensionsMm,
  generatedIdentityText,
  generatedVerificationLabel,
} from "../../../../shared/lab/generatedComponent";

/** Existing generated parts are reused from the stored catalog model: never generated again. */
const session: MarketSession = {
  getAccessToken: async () => "token-from-test-session",
  getCurrentUser: async () => ({ id: "u2", role: "STUDENT" }),
};
const reply = (body: unknown, status = 200) =>
  ({ ok: status < 400, status, json: async () => body }) as Response;
const KEY = "generated-0123456789abcdef0123456789abcdef01234567";
const part = {
  key: KEY,
  categoryId: "sensors",
  nameEn: "Adafruit BME280 2652",
  nameAr: "Adafruit BME280 2652",
  description: "AI-generated, unverified information.",
  typicalSupplyVoltage: null,
  modelId: KEY,
  modelVersion: 1,
  active: true,
  revision: 1,
  exactIdentityFields: [],
};
const stored = {
  id: KEY,
  name: "Adafruit BME280 2652",
  category: "Sensors",
  w: 2.54,
  d: 1.778,
  h: 0.4625,
  color: "#1f3f8f",
  vMax: 0,
  draw: 0,
  verification: "ENGINEERING_VERIFIED",
  exactIdentity: { manufacturer: "Unverified", model: "Adafruit BME280 2652", variant: "Unknown" },
  spec: {
    physical: {
      modelType: "generic",
      dimensionsMm: { width: 25.4, depth: 17.779999999999998, height: 4.625 },
      connectors: [],
    },
  },
  information: {
    whatItIs: "Sensor breakout",
    typicalUse: "Sensing",
    voltage: "Unknown",
    safetyNotes: [],
  },
  pins: [
    { name: "VIN", kind: "power", dir: "in" },
    { name: "PAD", kind: "signal", dir: "io", unverified: true },
  ],
};
function server(exactMatch: string | null) {
  const calls: string[] = [];
  const fetchImpl = vi.fn((input: string, init?: RequestInit) => {
    const url = new URL(input);
    calls.push(`${init?.method ?? "GET"} ${url.pathname}`);
    if (url.pathname === "/v1/catalog/categories")
      return Promise.resolve(
        reply({
          items: [{ id: "sensors", nameEn: "sensors", nameAr: "sensors", sortOrder: 1 }],
          nextCursor: null,
        }),
      );
    if (url.pathname === "/v1/catalog/parts")
      return Promise.resolve(reply({ items: [part, part], nextCursor: null, exactMatch }));
    if (url.pathname === `/v1/catalog/parts/${KEY}`)
      return Promise.resolve(
        reply({ ...part, generated: stored, guides: [], pinCount: 0, documentCount: 0 }),
      );
    return Promise.resolve(reply({ items: [], nextCursor: null }));
  });
  return { calls, fetchImpl };
}
afterEach(() => {
  delete CATALOG_MAP[KEY];
  vi.restoreAllMocks();
});

describe("stored generated components", () => {
  it("loads the stored model once, keeps its verification and pin restrictions, and makes no generation request", async () => {
    const { calls, fetchImpl } = server(null);
    const client = createMarketClient({ baseUrl: "http://api.test", session, fetchImpl });
    const [first, second] = await Promise.all([
      loadGeneratedPart(client, { ...part, modelVersion: 7 }),
      loadGeneratedPart(client, { ...part, modelVersion: 7 }),
    ]);
    expect(first).toBe(second);
    expect(first?.item).toMatchObject({ key: KEY, model: KEY, name: "Adafruit BME280 2652" });
    expect(first?.verification).toBe("ENGINEERING_VERIFIED");
    expect(CATALOG_MAP[KEY]?.pins[1]?.unverified).toBe(true);
    expect(calls).toEqual([`GET /v1/catalog/parts/${KEY}`]);
    expect(calls.some((call) => call.includes("generation-jobs"))).toBe(false);
  });

  it("gives a generated search result its model, BOM and 3D Lab actions, and hides Request only for an exact match", async () => {
    const { calls, fetchImpl } = server(KEY);
    const onAdd = vi.fn(),
      onLab = vi.fn(),
      onShowOnBench = vi.fn();
    render(
      <MarketSessionProvider session={session} baseUrl="http://api.test" fetchImpl={fetchImpl}>
        <CatalogLibrary
          previews={{}}
          bom={[]}
          onDetails={() => undefined}
          onShowOnBench={onShowOnBench}
          onAdd={onAdd}
          onLab={onLab}
        />
      </MarketSessionProvider>,
    );
    fireEvent.change(screen.getByLabelText("Search components"), {
      target: { value: "Adafruit BME280 2652" },
    });
    const lab = await screen.findByRole("button", { name: /Add to 3D Lab/ });
    expect(screen.queryByText("No local 3D model for this key")).toBeNull();
    // A duplicated row is shown once.
    expect(screen.getAllByRole("button", { name: /Add to 3D Lab/ })).toHaveLength(1);
    fireEvent.click(lab);
    expect(onLab).toHaveBeenCalledWith(expect.objectContaining({ key: KEY, model: KEY }));
    fireEvent.click(screen.getByRole("button", { name: /Add to BOM/ }));
    expect(onAdd).toHaveBeenCalledWith(expect.objectContaining({ key: KEY }));
    fireEvent.click(screen.getByRole("button", { name: "Show on workbench" }));
    expect(onShowOnBench).toHaveBeenCalledWith(expect.objectContaining({ key: KEY }), undefined);
    expect(screen.getByText("Engineering verified")).toBeTruthy();
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Request component" })).toBeNull(),
    );
    // Category labels are not repeated when both names are the same.
    expect(screen.queryByText(/sensors · sensors/)).toBeNull();
    expect(calls.some((call) => call.includes("generation-jobs"))).toBe(false);
  });

  it("keeps Request visible when the API confirms no exact match", async () => {
    const { fetchImpl } = server(null);
    render(
      <MarketSessionProvider session={session} baseUrl="http://api.test" fetchImpl={fetchImpl}>
        <CatalogLibrary
          previews={{}}
          bom={[]}
          onDetails={() => undefined}
          onShowOnBench={() => undefined}
          onAdd={() => undefined}
          onLab={() => undefined}
        />
      </MarketSessionProvider>,
    );
    fireEvent.change(screen.getByLabelText("Search components"), { target: { value: "BME280" } });
    expect(await screen.findByRole("button", { name: "Request component" })).toBeTruthy();
  });

  it("waits for the current search result before offering a generation request", async () => {
    let finishSearch!: (response: Response) => void;
    const fetchImpl = vi.fn((input: string) => {
      const url = new URL(input);
      if (url.pathname === "/v1/catalog/categories")
        return Promise.resolve(reply({ items: [], nextCursor: null }));
      if (
        url.pathname === "/v1/catalog/parts" &&
        url.searchParams.get("search") === "Unknown ZQ981"
      )
        return new Promise<Response>((resolve) => {
          finishSearch = resolve;
        });
      return Promise.resolve(reply({ items: [], nextCursor: null, exactMatch: null }));
    });
    render(
      <MarketSessionProvider session={session} baseUrl="http://api.test" fetchImpl={fetchImpl}>
        <CatalogLibrary
          previews={{}}
          bom={[]}
          onDetails={() => undefined}
          onShowOnBench={() => undefined}
          onAdd={() => undefined}
          onLab={() => undefined}
        />
      </MarketSessionProvider>,
    );
    await waitFor(() => expect(fetchImpl).toHaveBeenCalled());
    fireEvent.change(screen.getByLabelText("Search components"), {
      target: { value: "Unknown ZQ981" },
    });
    await waitFor(() => expect(finishSearch).toBeDefined());
    expect(screen.queryByRole("button", { name: "Request component" })).toBeNull();
    finishSearch(reply({ items: [], nextCursor: null, exactMatch: null }));
    expect(await screen.findByRole("button", { name: "Request component" })).toBeTruthy();
  });

  it("shows a failed request and permits a retry with a loading state and successful result", async () => {
    let attempts = 0;
    let finishRequest!: (response: Response) => void;
    const fetchImpl = vi.fn((input: string, init?: RequestInit) => {
      const url = new URL(input);
      if (url.pathname === "/v1/catalog/categories")
        return Promise.resolve(reply({ items: [], nextCursor: null }));
      if (url.pathname === "/v1/catalog/parts")
        return Promise.resolve(reply({ items: [], nextCursor: null, exactMatch: null }));
      if (url.pathname === "/v1/catalog/generation-jobs" && init?.method === "POST") {
        attempts++;
        if (attempts === 1)
          return Promise.resolve(reply({ message: "Generation unavailable" }, 503));
        return new Promise<Response>((resolve) => {
          finishRequest = resolve;
        });
      }
      if (url.pathname === "/v1/catalog/generation-jobs/job-1")
        return Promise.resolve(
          reply({ state: "COMPLETED", stage: "catalog-persistence", key: KEY, generated: true }),
        );
      return Promise.resolve(reply({ items: [], nextCursor: null }));
    });
    const onDetails = vi.fn();
    render(
      <MarketSessionProvider session={session} baseUrl="http://api.test" fetchImpl={fetchImpl}>
        <CatalogLibrary
          previews={{}}
          bom={[]}
          onDetails={onDetails}
          onShowOnBench={() => undefined}
          onAdd={() => undefined}
          onLab={() => undefined}
        />
      </MarketSessionProvider>,
    );
    fireEvent.change(screen.getByLabelText("Search components"), {
      target: { value: "Unknown ZQ981" },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Request component" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Generation unavailable");
    fireEvent.click(screen.getByRole("button", { name: "Request component" }));
    expect(await screen.findByRole("button", { name: "Waiting to start" })).toBeDisabled();
    await waitFor(() => expect(finishRequest).toBeDefined());
    finishRequest(reply({ jobId: "job-1" }));
    await waitFor(() => expect(onDetails).toHaveBeenCalledWith(KEY));
    expect(attempts).toBe(2);
  });

  it("shows stored verification, a clean identity and rounded dimensions in the specifications", async () => {
    const { fetchImpl } = server(null);
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(
      <MarketSessionProvider session={session} baseUrl="http://api.test" fetchImpl={fetchImpl}>
        <CatalogPartDialog
          partKey={KEY}
          onClose={() => undefined}
          onAdd={() => undefined}
          onLab={() => undefined}
        />
      </MarketSessionProvider>,
    );
    expect(await screen.findByText("Verification: Engineering verified")).toBeTruthy();
    expect(screen.getByText("Identity: Adafruit BME280 2652")).toBeTruthy();
    expect(
      screen.getByText("Dimensions (W × D × H): 25.4 × 17.78 × 4.63 mm (approximate)"),
    ).toBeTruthy();
    expect(
      consoleError.mock.calls.some((args) =>
        args.some((value) => String(value).includes("same key")),
      ),
    ).toBe(false);
  });

  it("formats shared labels without placeholders", () => {
    expect(
      generatedIdentityText({ manufacturer: "Unverified", model: "HC-SR04", variant: "Unknown" }),
    ).toBe("HC-SR04");
    expect(
      generatedIdentityText({
        manufacturer: "DFRobot",
        model: "SEN0193",
        variant: "DFRobot SEN0193 v2",
      }),
    ).toBe("DFRobot SEN0193 v2");
    expect(generatedIdentityText(null)).toBeNull();
    expect(formatDimensionsMm({ width: 98.044, depth: 22.987, height: 8 })).toBe(
      "98.04 × 22.99 × 8 mm",
    );
    expect(formatDimensionsMm({ width: Number.NaN, depth: 1, height: 1 })).toBeNull();
    expect(generatedVerificationLabel("PROVISIONAL")).toBe("Provisional");
    expect(generatedVerificationLabel(undefined)).toBe("Unverified");
  });
});
