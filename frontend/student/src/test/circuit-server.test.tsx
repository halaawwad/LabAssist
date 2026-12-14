import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("../../../../shared/auth/web-session", () => ({
  webClient: () => ({ authorizedRequest: mocks.request }),
}));
import { useServerProject } from "../lib/lab/useServerProject";
const data = { parts: [], wires: [] };
const record = {
  id: "one",
  name: "Team circuit",
  ownerId: "noor",
  projectId: "p",
  projectName: "CropBot",
  termName: "Current",
  teamShared: true,
  readOnly: false,
  demonstration: false,
  revision: 4,
  headVersion: "v4",
  updated: 1,
  data,
  versions: [{ id: "v4", label: "Saved", date: 1, data }],
};
const workspace = {
  actorId: "noor",
  circuits: [record],
  projects: [],
  publications: [],
  requests: [],
};
beforeEach(() => {
  mocks.request.mockReset();
  localStorage.clear();
  window.history.replaceState({}, "", "/lab");
});
it("keeps edits after a stale save and never writes server data into local demo storage", async () => {
  mocks.request.mockImplementation((path: string) =>
    path === "/circuits/workspace"
      ? Promise.resolve(structuredClone(workspace))
      : path === "/circuits/catalog"
        ? Promise.resolve([{ id: "led-red", version: 1, pins: [] }])
        : Promise.reject({ status: 409 }),
  );
  const { result } = renderHook(() => useServerProject(true));
  await waitFor(() => expect(result.current.archiveLoading).toBe(false));
  act(() =>
    result.current.edit((d) => ({
      ...d,
      parts: [{ id: "led", type: "led-red", x: 2, z: 1, rot: 0 }],
    })),
  );
  await act(async () => {
    expect(await result.current.save()).toBe(false);
  });
  expect(result.current.dirty).toBe(true);
  expect(result.current.active.data.parts).toHaveLength(1);
  expect(result.current.archiveError).toContain("teammate");
  expect(mocks.request.mock.calls.find((x) => x[0] === "/circuits/commands")?.[2]).toMatchObject({
    action: "save",
    id: "one",
    revision: 4,
  });
  expect(localStorage.getItem("hardwaremate.lab.project.v1")).toBeNull();
});
it("does not fall back to a fabricated project when the server fails", async () => {
  mocks.request.mockRejectedValue(new Error("Offline"));
  const { result } = renderHook(() => useServerProject(true));
  await waitFor(() => expect(result.current.archiveLoading).toBe(false));
  expect(result.current.project.circuits).toEqual([]);
  expect(result.current.readOnly).toBe(true);
  expect(result.current.archiveError).toContain("Offline");
});
it("loads a published snapshot as read only rather than changing the source", async () => {
  window.history.replaceState({}, "", "/lab?publication=pub");
  mocks.request.mockImplementation((path: string) =>
    Promise.resolve(
      path === "/circuits/workspace"
        ? workspace
        : path === "/circuits/publications/pub"
          ? { id: "pub", title: "Frozen publication", active: true, data }
          : [],
    ),
  );
  const { result } = renderHook(() => useServerProject(true));
  await waitFor(() => expect(result.current.archiveLoading).toBe(false));
  expect(result.current.active.name).toBe("Frozen publication");
  expect(result.current.readOnly).toBe(true);
  await act(async () => {
    expect(await result.current.save()).toBe(false);
  });
  expect(mocks.request.mock.calls.some((x) => x[0] === "/circuits/commands")).toBe(false);
});

it("applies rapid edits and undo/redo without losing the first update", async () => {
  mocks.request.mockImplementation((path: string) =>
    Promise.resolve(path === "/circuits/workspace" ? workspace : []),
  );
  const { result } = renderHook(() => useServerProject(true));
  await waitFor(() => expect(result.current.archiveLoading).toBe(false));
  act(() => {
    result.current.edit((d) => ({
      ...d,
      parts: [...d.parts, { id: "a", type: "led-red", x: 0, z: 0, rot: 0 }],
    }));
    result.current.edit((d) => ({
      ...d,
      parts: [...d.parts, { id: "b", type: "led-red", x: 1, z: 0, rot: 0 }],
    }));
  });
  expect(result.current.active.data.parts.map((p) => p.id)).toEqual(["a", "b"]);
  act(() => result.current.undo());
  expect(result.current.active.data.parts.map((p) => p.id)).toEqual(["a"]);
  act(() => result.current.redo());
  expect(result.current.active.data.parts.map((p) => p.id)).toEqual(["a", "b"]);
});
it("blocks rename, archive and restore while edits are unsaved", async () => {
  mocks.request.mockImplementation((path: string) =>
    Promise.resolve(path === "/circuits/workspace" ? workspace : []),
  );
  const { result } = renderHook(() => useServerProject(true));
  await waitFor(() => expect(result.current.archiveLoading).toBe(false));
  act(() => result.current.edit((d) => ({ ...d, parts: [] })));
  await act(async () => {
    expect(await result.current.renameCircuit("one", "Renamed")).toBe(false);
    expect(await result.current.deleteCircuit("one")).toBe(false);
    expect(await result.current.restoreVersion("v4")).toBe(false);
    expect(await result.current.reload()).toBe(false);
  });
  expect(result.current.dirty).toBe(true);
  expect(mocks.request.mock.calls.some((x) => x[0] === "/circuits/commands")).toBe(false);
});
it("does not substitute the first circuit for a missing requested version", async () => {
  window.history.replaceState({}, "", "/lab?circuit=one&version=missing");
  mocks.request.mockImplementation((path: string) =>
    Promise.resolve(path === "/circuits/workspace" ? workspace : []),
  );
  const { result } = renderHook(() => useServerProject(true));
  await waitFor(() => expect(result.current.archiveLoading).toBe(false));
  expect(result.current.active.id).toBe("");
  expect(result.current.archiveError).toContain("version");
  expect(result.current.project.circuits).toHaveLength(1);
});
it("keeps the same request key when the write response is lost", async () => {
  const requests: Record<string, unknown>[] = [];
  mocks.request.mockImplementation(
    (path: string, _method?: string, body?: Record<string, unknown>) => {
      if (path === "/circuits/commands") {
        requests.push(body!);
        return Promise.reject(new Error("Connection lost"));
      }
      return Promise.resolve(path === "/circuits/workspace" ? workspace : []);
    },
  );
  const { result } = renderHook(() => useServerProject(true));
  await waitFor(() => expect(result.current.archiveLoading).toBe(false));
  await act(async () => {
    await result.current.save();
  });
  await act(async () => {
    await result.current.save();
  });
  expect(requests).toHaveLength(2);
  expect(requests[0]!["requestKey"]).toBe(requests[1]!["requestKey"]);
});
it("a canceled new circuit retains edits and makes no mutation", async () => {
  mocks.request.mockImplementation((path: string) =>
    Promise.resolve(path === "/circuits/workspace" ? workspace : []),
  );
  const { result } = renderHook(() => useServerProject(true));
  await waitFor(() => expect(result.current.archiveLoading).toBe(false));
  act(() => result.current.edit((d) => ({ ...d, parts: [] })));
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  await act(async () => {
    expect(await result.current.createCircuit("Another idea")).toBe(false);
  });
  expect(result.current.dirty).toBe(true);
  expect(mocks.request.mock.calls.some((x) => x[0] === "/circuits/commands")).toBe(false);
  confirm.mockRestore();
});

it("retries unavailable catalog before creating and never mutates while pin mappings are unavailable", async () => {
  let ready = false;
  const known = [{ id: "led-red", version: 1, pins: [] }];
  mocks.request.mockImplementation((path: string) =>
    path === "/circuits/catalog"
      ? ready
        ? Promise.resolve(known)
        : Promise.reject(new Error("Catalog offline"))
      : path === "/circuits/workspace"
        ? Promise.resolve(workspace)
        : Promise.resolve([{ id: "one" }]),
  );
  const { result } = renderHook(() => useServerProject(true));
  await waitFor(() => expect(result.current.archiveLoading).toBe(false));
  expect(result.current.models).toHaveLength(0);
  await act(async () => expect(await result.current.createCircuit("Not yet")).toBe(false));
  expect(mocks.request.mock.calls.filter((c) => c[0] === "/circuits/commands")).toHaveLength(0);
  ready = true;
  await act(async () => expect(await result.current.createCircuit("Ready")).toBe(true));
  expect(result.current.models).toEqual(known);
  expect(mocks.request.mock.calls.filter((c) => c[0] === "/circuits/commands")).toHaveLength(1);
  expect(result.current.active.data).toEqual(data);
});
