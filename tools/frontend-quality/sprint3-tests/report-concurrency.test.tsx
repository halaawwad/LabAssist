import { act, renderHook, waitFor, render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { ApiError } from "../../../shared/auth/session-client";
import {
  ReportWorkspaceClient,
  ReportEditConflict,
  useReportWorkspace,
  reportFailure,
} from "../../../shared/reports/useReportWorkspace";
import { ReportConflictPanel } from "../../../shared/reports/ReportConflictPanel";
function fixture(kind: "FINAL" | "PRESENTATION" = "FINAL") {
  let doc: any = {
    id: "d",
    kind,
    revision: 0,
    state: "DRAFT",
    savedAt: "now",
    content: { meta: { title: "CropBot", supervisor: "Ashraf" }, sections: [] },
    submissions: [],
  };
  let offline = false;
  const puts: any[] = [];
  const client = (id: string) => ({
    account: { id },
    authorizedRequest: vi.fn(async (path: string, method = "GET", body?: any): Promise<any> => {
      if (path.endsWith("/window")) return { isOpen: true, revision: 0, closesAt: null };
      if (method === "PUT") {
        puts.push(body);
        if (offline) throw new ApiError(0);
        if (body.expectedRevision !== doc.revision) throw new ApiError(409);
        doc = { ...doc, revision: doc.revision + 1, content: structuredClone(body.content) };
      }
      return structuredClone(doc);
    }),
  });
  const a = client("Noor"),
    b = client("Hala");
  return {
    a,
    b,
    noor: new ReportWorkspaceClient<any>(a as any, "Noor", "p", kind),
    hala: new ReportWorkspaceClient<any>(b as any, "Hala", "p", kind),
    get: () => structuredClone(doc),
    puts,
    setOffline: (value: boolean) => (offline = value),
  };
}
describe("teammate report saves", () => {
  it("merges Noor's title with Hala's supervisor change without replacing either", async () => {
    const f = fixture();
    await Promise.all([f.noor.load(), f.hala.load()]);
    await f.noor.save({ ...f.get().content, meta: { title: "Noor title", supervisor: "Ashraf" } });
    await f.hala.save({
      ...f.hala.document!.content,
      meta: { title: "CropBot", supervisor: "Hala supervisor" },
    });
    expect(f.get().content.meta).toEqual({ title: "Noor title", supervisor: "Hala supervisor" });
    expect(f.get().revision).toBe(2);
    expect(f.puts.map((p) => p.expectedRevision)).toEqual([0, 0, 1]);
    expect(f.hala.conflict).toBeNull();
  });
  it("preserves the winner, the loser's screen and blocks submission until explicit resolution", async () => {
    const f = fixture();
    await Promise.all([f.noor.load(), f.hala.load()]);
    await f.noor.save({ ...f.get().content, meta: { title: "Noor", supervisor: "Ashraf" } });
    await expect(
      f.hala.save({ ...f.hala.document!.content, meta: { title: "Hala", supervisor: "Ashraf" } }),
    ).rejects.toBeInstanceOf(ReportEditConflict);
    expect(f.hala.document!.revision).toBe(0);
    expect(f.get().content.meta.title).toBe("Noor");
    expect(f.hala.conflict!.mine.meta.title).toBe("Hala");
    await expect(f.hala.submit()).rejects.toThrow("Resolve");
    await expect(f.hala.resolveConflict({})).rejects.toThrow("Choose");
    const c = f.hala.conflict!;
    await f.hala.resolveConflict({ [c.merge.conflicts[0].id]: "mine" });
    expect(f.get().content.meta.title).toBe("Hala");
    expect(f.hala.conflict).toBeNull();
  });
  it("keeps the teammate's version when explicitly selected", async () => {
    const f = fixture();
    await f.noor.load();
    await f.hala.load();
    await f.noor.save({ x: 1 });
    await expect(f.hala.save({ x: 2 })).rejects.toThrow();
    const c = f.hala.conflict!;
    await f.hala.resolveConflict(
      Object.fromEntries(c.merge.conflicts.map((c) => [c.id, "theirs"])),
    );
    expect(f.get().content).toEqual({ x: 1 });
  });
  it("detects a third edit during resolution, rather than overwriting it", async () => {
    const f = fixture();
    await f.noor.load();
    await f.hala.load();
    await f.noor.save({ x: 1 });
    await expect(f.hala.save({ x: 2 })).rejects.toThrow();
    const c = f.hala.conflict!;
    await f.noor.save({ x: 3 });
    await expect(
      f.hala.resolveConflict(Object.fromEntries(c.merge.conflicts.map((c) => [c.id, "mine"]))),
    ).rejects.toBeInstanceOf(ReportEditConflict);
    expect(f.get().content).toEqual({ x: 3 });
    expect(f.hala.conflict!.mine).toEqual({ x: 2 });
  });
  it("retains both copies after a network failure and allows retry", async () => {
    const f = fixture();
    await f.noor.load();
    await f.hala.load();
    await f.noor.save({ x: 1 });
    await expect(f.hala.save({ x: 2 })).rejects.toThrow();
    const c = f.hala.conflict!;
    f.setOffline(true);
    await expect(
      f.hala.resolveConflict(Object.fromEntries(c.merge.conflicts.map((c) => [c.id, "mine"]))),
    ).rejects.toThrow();
    expect(f.hala.conflict).toBe(c);
    expect(f.get().content).toEqual({ x: 1 });
    f.setOffline(false);
    await f.hala.resolveConflict(Object.fromEntries(c.merge.conflicts.map((c) => [c.id, "mine"])));
    expect(f.get().content).toEqual({ x: 2 });
  });
  it("does not merge a deliberate reset or presentation and rejects crossed accounts", async () => {
    for (const kind of ["FINAL", "PRESENTATION"] as const) {
      const f = fixture(kind);
      await f.noor.load();
      await f.hala.load();
      await f.noor.save({ x: 1 });
      await expect(f.hala.save({ x: 2 }, { startNew: true })).rejects.toBeInstanceOf(ApiError);
      expect(f.hala.conflict).toBeNull();
      f.b.account.id = "Other";
      await expect(f.hala.resolveConflict({})).rejects.toThrow();
    }
    const f = fixture();
    await f.noor.load();
    await expect(f.noor.resolveConflict({})).rejects.toThrow("No competing");
  });
  it("renders both copies, requires each choice and invokes explicit save only", async () => {
    const f = fixture();
    await f.noor.load();
    await f.hala.load();
    await f.noor.save({ x: 1 });
    await expect(f.hala.save({ x: 2 })).rejects.toThrow();
    const resolve = vi.fn(async () => true);
    render(<ReportConflictPanel conflict={f.hala.conflict!} onResolve={resolve} busy={false} />);
    const button = screen.getByRole("button", { name: /Save reviewed draft/ });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getAllByRole("radio")[0]);
    fireEvent.click(button);
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(reportFailure(new ReportEditConflict(409))).toContain("teammate");
  });
  it("exposes a preserved conflict through the React hook and saves the reviewed copy", async () => {
    const f = fixture();
    const { result } = renderHook(() => useReportWorkspace<any>(f.b as any, "Hala", "p", "FINAL"));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    await f.noor.load();
    await f.noor.save({ x: 1 });
    await act(async () => {
      expect(await result.current.save({ x: 2 })).toBe(false);
    });
    expect(result.current.conflict).not.toBeNull();
    await act(async () => {
      expect(
        await result.current.resolveConflict(
          Object.fromEntries(result.current.conflict!.merge.conflicts.map((c) => [c.id, "mine"])),
        ),
      ).toBe(true);
    });
    expect(result.current.document?.content).toEqual({ x: 2 });
  });
});
