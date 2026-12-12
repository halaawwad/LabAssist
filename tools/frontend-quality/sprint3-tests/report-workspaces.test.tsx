import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { ApiError } from "../../../shared/auth/session-client";
import {
  ReportWorkspaceClient,
  useReportWorkspace,
  reportFailure,
} from "../../../shared/reports/useReportWorkspace";
const doc = {
  id: "d",
  kind: "FINAL",
  revision: 3,
  state: "DRAFT",
  savedAt: "now",
  content: { text: "saved" },
  submissions: [],
};
function fixture() {
  const client = {
    account: { id: "a" },
    authorizedRequest: vi.fn(async (path: string, method = "GET", body?: any): Promise<any> =>
      path.endsWith("/window")
        ? { revision: 0, isOpen: true, closesAt: null }
        : method === "PUT"
          ? { ...doc, revision: 4, content: body.content }
          : method === "POST"
            ? { id: "submission" }
            : { ...doc },
    ),
  };
  return { client, store: new ReportWorkspaceClient<any>(client as any, "a", "p", "FINAL") };
}
describe("Project report transport", () => {
  it("loads project content and window then saves the exact captured revision", async () => {
    const { store, client } = fixture();
    await store.load();
    await store.save({ text: "new" });
    expect(client.authorizedRequest).toHaveBeenCalledWith(
      "/projects/p/report-workspaces/FINAL",
      "PUT",
      { expectedRevision: 3, content: { text: "new" } },
    );
    expect(store.document?.content).toEqual({ text: "new" });
  });
  it("treats an empty response as no draft and uses -1 for atomic creation", async () => {
    const { store, client } = fixture();
    client.authorizedRequest
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ revision: -1, isOpen: true, closesAt: null });
    await store.load();
    await store.save({ text: "new" });
    expect(client.authorizedRequest).toHaveBeenLastCalledWith(
      "/projects/p/report-workspaces/FINAL",
      "PUT",
      { expectedRevision: -1, content: { text: "new" } },
    );
  });
  it("rejects saving before loading and preserves the existing version on conflict", async () => {
    const { store, client } = fixture();
    await expect(store.save({})).rejects.toThrow();
    await store.load();
    client.authorizedRequest.mockRejectedValueOnce(new ApiError(409));
    await expect(store.save({ text: "mine" })).rejects.toThrow();
    expect(store.document?.revision).toBe(3);
    await store.save({ text: "retry" });
    expect(store.document?.revision).toBe(4);
  });
  it("rejects crossed accounts even when an old network response arrives late", async () => {
    const { store, client } = fixture();
    client.account.id = "b";
    await expect(store.load()).rejects.toThrow();
    client.account.id = "a";
    client.authorizedRequest.mockImplementationOnce(async () => {
      client.account.id = "b";
      return doc;
    });
    await expect(store.load()).rejects.toThrow();
    expect(store.loaded).toBe(false);
  });
  it("retains one submission request key after an ambiguous network failure", async () => {
    const { store, client } = fixture();
    await store.load();
    client.authorizedRequest.mockRejectedValueOnce(new ApiError(0));
    await expect(store.submit()).rejects.toThrow();
    expect(store.submissionPending).toBe(true);
    const first = client.authorizedRequest.mock.calls.at(-1)?.[2];
    await store.submit();
    expect(client.authorizedRequest.mock.calls.findLast((c) => c[1] === "POST")?.[2]).toEqual(
      first,
    );
    expect(store.submissionPending).toBe(false);
  });
  it("does not allow concurrent saves or submission before a saved document exists", async () => {
    const { store, client } = fixture();
    await expect(store.submit()).rejects.toThrow();
    await store.load();
    let finish!: (value: any) => void;
    client.authorizedRequest.mockImplementationOnce(
      () =>
        new Promise((r) => {
          finish = r;
        }),
    );
    const saving = store.save({ text: "one" });
    await expect(store.save({ text: "two" })).rejects.toThrow();
    await expect(store.submit()).rejects.toThrow();
    finish(doc);
    await saving;
    store.document = null;
    await expect(store.submit()).rejects.toThrow();
  });
  it("does not accept a save response after account logout", async () => {
    const { store, client } = fixture();
    await store.load();
    client.authorizedRequest.mockImplementationOnce(async () => {
      client.account.id = "b";
      return doc;
    });
    await expect(store.save({})).rejects.toThrow();
    expect(store.document?.content).toEqual({ text: "saved" });
  });
  it("uses precise conflict text and connection text for other failures", () => {
    expect(reportFailure(new ApiError(409))).toContain("not been overwritten");
    expect(reportFailure(new Error())).toContain("connection");
  });
});
describe("Report workspace hook", () => {
  it("loads, saves, reports failures without discarding the draft, and explicitly reloads", async () => {
    const { client } = fixture();
    const { result } = renderHook(() => useReportWorkspace<any>(client as any, "a", "p", "FINAL"));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    await act(async () => {
      expect(await result.current.save({ text: "new" })).toBe(true);
    });
    expect(result.current.document?.revision).toBe(4);
    client.authorizedRequest.mockRejectedValueOnce(new ApiError(409));
    await act(async () => {
      expect(await result.current.save({ text: "mine" })).toBe(false);
    });
    expect(result.current.error).toContain("changed");
    expect(result.current.document?.revision).toBe(4);
    await act(async () => {
      await result.current.reload();
    });
    expect(result.current.error).toBe("");
  });
  it("hides old-account data and rejects saving while disconnected", async () => {
    const { client } = fixture();
    const { result, rerender } = renderHook(
      ({ account }: { account: string | undefined }) =>
        useReportWorkspace<any>(client as any, account, "p", "PRESENTATION"),
      { initialProps: { account: "a" as string | undefined } },
    );
    await waitFor(() => expect(result.current.loaded).toBe(true));
    rerender({ account: undefined });
    expect(result.current.document).toBe(null);
    await act(async () => {
      expect(await result.current.save({})).toBe(false);
      await result.current.reload();
    });
  });
  it("recovers after initial loading fails", async () => {
    const { client } = fixture();
    client.authorizedRequest.mockRejectedValueOnce(new ApiError(0));
    const { result } = renderHook(() => useReportWorkspace<any>(client as any, "a", "p", "FINAL"));
    await waitFor(() => expect(result.current.error).toContain("connection"));
    expect(result.current.loaded).toBe(false);
    await act(async () => {
      expect(await result.current.save({})).toBe(false);
      await result.current.reload();
    });
    expect(result.current.loaded).toBe(true);
  });
  it("ignores loading completion after unmount", async () => {
    const { client } = fixture();
    let finish!: (v: any) => void;
    client.authorizedRequest.mockImplementationOnce(
      () =>
        new Promise((r) => {
          finish = r;
        }),
    );
    const { unmount } = renderHook(() => useReportWorkspace<any>(client as any, "a", "p", "FINAL"));
    unmount();
    await act(async () => {
      finish(doc);
    });
  });
});

it("hook submission reports ambiguity, retries one key and hides old scope responses", async () => {
  const { client } = fixture();
  const hook = renderHook(
    ({ owner }: { owner: string | undefined }) =>
      useReportWorkspace<any>(client as any, owner, "p", "FINAL"),
    { initialProps: { owner: "a" as string | undefined } },
  );
  await waitFor(() => expect(hook.result.current.loaded).toBe(true));
  client.authorizedRequest.mockRejectedValueOnce(new ApiError(0));
  await act(async () => {
    expect(await hook.result.current.submit()).toBe(false);
  });
  expect(hook.result.current.submissionPending).toBe(true);
  expect(hook.result.current.error).toContain("connection");
  await act(async () => {
    expect(await hook.result.current.submit()).toBe(true);
  });
  expect(hook.result.current.error).toBe("");
  let finish!: (v: any) => void;
  client.authorizedRequest.mockImplementationOnce(
    () =>
      new Promise((r) => {
        finish = r;
      }),
  );
  let pending!: Promise<boolean>;
  act(() => {
    pending = hook.result.current.submit();
  });
  hook.rerender({ owner: undefined });
  await act(async () => {
    finish({ id: "sub" });
    expect(await pending).toBe(false);
  });
  expect(hook.result.current.document).toBe(null);
  await act(async () => {
    expect(await hook.result.current.submit()).toBe(false);
  });
});

it("lists and restores history with the exact captured revision and refuses concurrent restores", async () => {
  const { client, store } = fixture();
  await expect(store.restore("v")).rejects.toThrow();
  await store.load();
  client.authorizedRequest.mockResolvedValueOnce({
    items: [{ id: "v", number: 1 }],
    nextBefore: null,
  });
  expect((await store.history(3)).items[0].id).toBe("v");
  expect(client.authorizedRequest).toHaveBeenLastCalledWith(
    "/projects/p/report-workspaces/FINAL/versions?before=3",
  );
  client.authorizedRequest.mockResolvedValueOnce({ items: [], nextBefore: null });
  await store.history();
  expect(client.authorizedRequest).toHaveBeenLastCalledWith(
    "/projects/p/report-workspaces/FINAL/versions",
  );
  let finish!: (v: any) => void;
  client.authorizedRequest.mockImplementationOnce(
    () =>
      new Promise((r) => {
        finish = r;
      }),
  );
  const restoring = store.restore("v");
  await expect(store.restore("v")).rejects.toThrow();
  finish({ restored: true });
  await restoring;
  expect(client.authorizedRequest.mock.calls.find((c) => c[0].endsWith("/restore"))?.[2]).toEqual({
    expectedRevision: 3,
    versionId: "v",
  });
});
it("loads feedback for the published student version atomically and rejects crossed-account history", async () => {
  const { client, store } = fixture();
  (client.account as any).role = "STUDENT";
  client.authorizedRequest.mockImplementation(async (path: string): Promise<any> =>
    path.endsWith("/window")
      ? { revision: 0, isOpen: true, closesAt: null }
      : path.includes("/submissions/")
        ? { content: { text: "Published" }, feedback: [{ id: "f", body: "Revise the results" }] }
        : { ...doc, submissions: [{ id: "sub", state: "SUBMITTED" }] },
  );
  await store.load();
  expect(store.opened?.feedback[0].body).toBe("Revise the results");
  client.authorizedRequest.mockImplementationOnce(async () => {
    client.account.id = "other";
    return { items: [] };
  });
  await expect(store.history()).rejects.toThrow();
});
it("hook restores, preserves failed edits and exposes history errors without a local fallback", async () => {
  const { client } = fixture();
  const { result } = renderHook(() => useReportWorkspace<any>(client as any, "a", "p", "FINAL"));
  await waitFor(() => expect(result.current.loaded).toBe(true));
  await act(async () => {
    expect(await result.current.restore("v")).toBe(true);
  });
  client.authorizedRequest.mockRejectedValueOnce(new ApiError(409));
  await act(async () => {
    expect(await result.current.restore("v")).toBe(false);
  });
  expect(result.current.error).toContain("changed");
  expect(result.current.document?.content).toEqual(doc.content);
  client.authorizedRequest.mockRejectedValueOnce(new ApiError(0));
  await act(async () => {
    await result.current.reload();
  });
  expect(result.current.document?.content).toEqual(doc.content);
  expect(result.current.loaded).toBe(false);
  await act(async () => {
    expect(await result.current.restore("v")).toBe(false);
  });
  const missing = renderHook(() => useReportWorkspace(null, undefined, undefined, "FINAL"));
  await act(async () => {
    await expect(missing.result.current.history()).rejects.toThrow();
    expect(await missing.result.current.restore("v")).toBe(false);
  });
});

it("refreshes the captured report revision after a matching PDF import only", async () => {
  const { client } = fixture();
  const hook = renderHook(() => useReportWorkspace<any>(client as any, "a", "p", "FINAL"));
  await waitFor(() => expect(hook.result.current.loaded).toBe(true));
  const calls = client.authorizedRequest.mock.calls.length;
  act(() =>
    window.dispatchEvent(
      new CustomEvent("labassist-report-imported", {
        detail: { projectId: "other", kind: "FINAL" },
      }),
    ),
  );
  expect(client.authorizedRequest.mock.calls.length).toBe(calls);
  client.authorizedRequest.mockImplementation(async (path) =>
    path.endsWith("/window")
      ? { revision: 0, isOpen: true, closesAt: null }
      : { ...doc, revision: 9 },
  );
  act(() =>
    window.dispatchEvent(
      new CustomEvent("labassist-report-imported", { detail: { projectId: "p", kind: "FINAL" } }),
    ),
  );
  await waitFor(() => expect(hook.result.current.document?.revision).toBe(9));
  hook.unmount();
});
it('explicitly detaches an uploaded final PDF only when converting into editor content',async()=>{
 const {store,client}=fixture();await store.load();await store.save({meta:{title:'Converted'},sections:[]},{detachImportedSource:true});expect(client.authorizedRequest).toHaveBeenLastCalledWith('/projects/p/report-workspaces/FINAL','PUT',expect.objectContaining({expectedRevision:3,detachImportedSource:true}));
});
