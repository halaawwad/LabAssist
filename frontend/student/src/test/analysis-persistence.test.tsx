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

  it.each(["legacy", "current"])(
    "edits and reopens a %s snapshot without losing extension fields",
    async (format) => {
      const item = {
        key: "fan",
        name: "Fan",
        quantity: 1,
        role: "cooling",
        reason: "air",
        customItem: "keep",
      };
      const rawResult = {
        language: "en",
        summary: "Ventilation",
        parts: [item],
        missing: [],
        dropped: 0,
        customResult: { keep: true },
      };
      type Snapshot = {
        result: typeof rawResult;
        data: Record<string, unknown>;
        estimates: Record<string, unknown>;
      };
      type Stored = (typeof rawResult & { customTop: string }) | (Snapshot & { customTop: string });
      let stored: Stored =
        format === "legacy"
          ? { ...rawResult, customTop: "keep" }
          : { result: rawResult, data: {}, estimates: {}, customTop: "keep" };
      const request = vi.fn(async (path: string, method = "GET", body?: { snapshot: Stored }) => {
        if (path.endsWith("/analysis-draft")) return { description: "" };
        if (path.endsWith("/analyses"))
          return [
            {
              id: "a",
              title: "Fan",
              description: "Original",
              createdAt: "2026-12-01",
              snapshot: stored,
            },
          ];
        if (method === "PATCH") {
          if (!body) throw new Error("Missing snapshot");
          stored = body.snapshot;
          return { id: "a" };
        }
        return {};
      });
      const client = { authorizedRequest: request } as unknown as SessionClient;
      const mount = () =>
        renderHook(({ current }) => useAnalysisPersistence(client, "p", current), {
          initialProps: { current: null as Snapshot | null },
        });
      const first = mount();
      await waitFor(() => expect(first.result.current.analyses).toHaveLength(1));
      let opened!: Snapshot;
      act(() => {
        opened = first.result.current.open(first.result.current.analyses[0]!, false);
      });
      first.rerender({ current: opened });
      first.rerender({ current: { ...opened, data: { fan: { name: "Loaded catalog detail" } } } });
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(request.mock.calls.some((call) => call[1] === "PATCH")).toBe(false);
      first.rerender({
        current: {
          ...opened,
          result: { ...opened.result, parts: [{ ...opened.result.parts[0]!, quantity: 4 }] },
        },
      });
      await waitFor(() =>
        expect(request.mock.calls.some((call) => call[1] === "PATCH")).toBe(true),
      );
      first.unmount();
      const savedResult = "result" in stored ? stored.result : stored;
      expect(stored.customTop).toBe("keep");
      expect(savedResult.customResult).toEqual({ keep: true });
      expect(savedResult.parts[0]).toMatchObject({ quantity: 4, customItem: "keep" });
      const second = mount();
      await waitFor(() => expect(second.result.current.analyses).toHaveLength(1));
      const reopened = second.result.current.open(
        second.result.current.analyses[0]!,
        false,
      ) as typeof opened;
      expect(reopened.result.parts[0]!.quantity).toBe(4);
      second.unmount();
    },
  );

  it("keeps a delayed save from changing the baseline of a newly opened project", async () => {
    const firstSnapshot = {
      result: { parts: [{ quantity: 1 }], missing: [] },
      data: {},
      estimates: {},
    };
    const secondSnapshot = {
      result: { parts: [{ quantity: 2 }], missing: [] },
      data: {},
      estimates: {},
    };
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const request = vi.fn(async (path: string, method = "GET") => {
      if (method === "PATCH") {
        await pending;
        return {};
      }
      if (path.endsWith("/analysis-draft")) return { description: "" };
      if (path.endsWith("/analyses"))
        return [
          {
            id: path.includes("/first/") ? "a" : "b",
            title: "Saved",
            description: "Idea",
            createdAt: "2026-12-01",
            snapshot: path.includes("/first/") ? firstSnapshot : secondSnapshot,
          },
        ];
      return {};
    });
    const client = { authorizedRequest: request } as unknown as SessionClient;
    const hook = renderHook(
      ({ project, current }) => useAnalysisPersistence(client, project, current),
      { initialProps: { project: "first", current: null as typeof firstSnapshot | null } },
    );
    await waitFor(() => expect(hook.result.current.analyses).toHaveLength(1));
    act(() => {
      hook.result.current.open(hook.result.current.analyses[0]!, false);
    });
    hook.rerender({
      project: "first",
      current: { ...firstSnapshot, result: { ...firstSnapshot.result, parts: [{ quantity: 3 }] } },
    });
    await waitFor(() => expect(request.mock.calls.some((call) => call[1] === "PATCH")).toBe(true));
    hook.rerender({ project: "second", current: null });
    await waitFor(() => expect(hook.result.current.analyses[0]?.id).toBe("b"));
    act(() => {
      hook.result.current.open(hook.result.current.analyses[0]!, false);
    });
    hook.rerender({ project: "second", current: secondSnapshot });
    await act(async () => {
      finish();
      await pending;
    });
    hook.rerender({ project: "second", current: { ...secondSnapshot, data: { loaded: true } } });
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(request.mock.calls.filter((call) => call[1] === "PATCH")).toHaveLength(1);
    hook.unmount();
  });
});
