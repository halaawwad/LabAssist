import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useAnalysisPersistence } from "../../../../shared/project-work/useAnalysisPersistence";
import type { SessionClient } from "../../../../shared/auth/session-client";

describe("project analysis persistence", () => {
  it("restores a private draft and shared analysis without AI calls, and saves edits", async () => {
    const analysis = { parts: [{ name: "Fan", quantity: 1 }], missing: [] };
    const snapshot = { result: analysis, data: {}, estimates: { "missing:Fan": { low: 2 } } };
    const saved = {
      id: "analysis-1",
      title: "Ventilation",
      description: "Original description",
      createdAt: "2026-12-04T00:00:00Z",
      snapshot,
    };
    const request = vi.fn(async (path: string, method = "GET") => {
      if (path.endsWith("/analysis-draft") && method === "GET")
        return { description: "My private draft" };
      if (path.endsWith("/analyses") && method === "GET") return [saved];
      return {};
    });
    const client = { authorizedRequest: request } as unknown as SessionClient;
    const { result, rerender, unmount } = renderHook(
      ({ current }) => useAnalysisPersistence(client, "project-1", current),
      { initialProps: { current: null as typeof snapshot | null } },
    );
    await waitFor(() => expect(result.current.analyses).toHaveLength(1));
    expect(result.current.description).toBe("My private draft");
    let restored: typeof snapshot | undefined;
    act(() => {
      restored = result.current.open(result.current.analyses[0]!);
    });
    expect(restored).toEqual(snapshot);
    expect(result.current.restored).toBe(true);
    expect(result.current.description).toBe("Original description");
    const modified = {
      ...snapshot,
      result: { ...analysis, parts: [{ name: "Fan", quantity: 3 }] },
    };
    rerender({ current: modified });
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith("/projects/project-1/analyses/analysis-1", "PATCH", {
        snapshot: modified,
        description: "Original description",
      }),
    );
    expect(request.mock.calls.every((call) => !call[0].startsWith("/project-analysis"))).toBe(true);
    act(() => result.current.setDescription("Updated private draft"));
    unmount();
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith("/projects/project-1/analysis-draft", "PUT", {
        description: "Updated private draft",
      }),
    );
  });
});
