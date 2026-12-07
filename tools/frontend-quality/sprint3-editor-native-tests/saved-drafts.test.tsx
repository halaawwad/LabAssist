import React from "react";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { SavedProjectDrafts } from "../../../mobile/src/native/reports/SavedProjectDrafts";
const f = vi.hoisted(() => ({ request: vi.fn(), restore: vi.fn(), history: true }));
vi.mock("@/components", () => ({
  Button: ({ title, onPress, disabled }: any) => (
    <button disabled={disabled} onClick={onPress}>
      {title}
    </button>
  ),
  AppText: ({ children }: any) => <span>{children}</span>,
}));
vi.mock("@/components/MobileKit", () => ({
  Panel: ({ children }: any) => <section>{children}</section>,
  kit: { wrap: {}, stack: {} },
}));
vi.mock("@/components/Disclosure", () => ({
  Disclosure: ({ title, children }: any) => <section aria-label={title}>{children}</section>,
}));
vi.mock("@/features/auth/client", () => ({
  authClient: { authorizedRequest: (...args: any[]) => f.request(...args) },
}));
vi.mock("../../../mobile/src/native/reports/liveProjectReports", () => ({
  useLiveReportHistory: () => (f.history ? { restore: f.restore } : null),
}));
const props = () => ({
  reportId: "project:final",
  kind: "FINAL" as const,
  editable: true,
  save: vi.fn(async () => true),
  reset: vi.fn(async () => true),
});
beforeEach(() => {
  f.history = true;
  f.request
    .mockReset()
    .mockResolvedValue([{ id: "v1", name: "First idea", savedAt: "2026-12-06T10:00:00Z" }]);
  f.restore.mockReset().mockResolvedValue(true);
});
afterEach(cleanup);
const click = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));
it("only restores after explicit confirmation, without saving the current idea", async () => {
  const p = props();
  render(<SavedProjectDrafts {...p} />);
  click(/^Refresh/);
  await screen.findByText("First idea");
  click(/^Open draft$/);
  expect(f.restore).not.toHaveBeenCalled();
  click(/^Cancel opening/);
  click(/^Open draft$/);
  click(/^Confirm open draft/);
  await waitFor(() => expect(f.restore).toHaveBeenCalledWith("project:final", "v1"));
  expect(p.save).not.toHaveBeenCalled();
});
it("starts empty without saving, and cancellation preserves the editor", async () => {
  const p = props();
  render(<SavedProjectDrafts {...p} />);
  click(/^Start new ·/);
  click(/^Cancel start new/);
  expect(p.reset).not.toHaveBeenCalled();
  click(/^Start new ·/);
  click(/^Start new without/);
  await waitFor(() => expect(p.reset).toHaveBeenCalledTimes(1));
  expect(p.save).not.toHaveBeenCalled();
  expect(await screen.findByText("New draft ready. No saved idea was added.")).toBeTruthy();
});
it("confirms bookmark removal, cancels safely, and keeps current work", async () => {
  const p = props();
  render(<SavedProjectDrafts {...p} />);
  click(/^Refresh/);
  await screen.findByText("First idea");
  click(/^Delete saved draft/);
  expect(f.request).toHaveBeenCalledTimes(1);
  click(/^Cancel ·/);
  expect(f.request).toHaveBeenCalledTimes(1);
  click(/^Delete saved draft/);
  click(/^Confirm delete/);
  await waitFor(() => expect(screen.queryByText("First idea")).toBeNull());
  expect(f.request).toHaveBeenLastCalledWith(
    "/projects/project/report-workspaces/FINAL/drafts/v1",
    "DELETE",
  );
  expect(p.save).not.toHaveBeenCalled();
});
it("keeps saved idea and reports an offline request", async () => {
  render(<SavedProjectDrafts {...props()} />);
  click(/^Refresh/);
  await screen.findByText("First idea");
  f.request.mockRejectedValueOnce(Error("offline"));
  click(/^Delete saved draft/);
  click(/^Confirm delete/);
  await screen.findByText("Could not complete the draft action. Your saved work is preserved.");
  expect(screen.getByText("First idea")).toBeTruthy();
});
it("does not start fresh on failed reset or claim a failed restore succeeded", async () => {
  const p = props();
  p.reset.mockResolvedValue(false);
  f.restore.mockResolvedValue(false);
  render(<SavedProjectDrafts {...p} />);
  click(/^Start new ·/);
  click(/^Start new without/);
  await screen.findByText("Could not complete the draft action. Your saved work is preserved.");
  click(/^Refresh/);
  await screen.findByText("First idea");
  click(/^Open draft$/);
  click(/^Confirm open draft/);
  await screen.findByText("Could not complete the draft action. Your saved work is preserved.");
  expect(screen.queryByText("Draft opened.")).toBeNull();
});
it("denies mutations for read-only work and does not mount without a live history provider", async () => {
  const p = props();
  const v = render(<SavedProjectDrafts {...p} editable={false} />);
  click(/^Refresh/);
  await screen.findByText("First idea");
  expect((screen.getByRole("button", { name: /^Start new ·/ }) as HTMLButtonElement).disabled).toBe(
    true,
  );
  expect(
    (screen.getByRole("button", { name: /^Delete saved draft/ }) as HTMLButtonElement).disabled,
  ).toBe(true);
  f.history = false;
  v.rerender(<SavedProjectDrafts {...p} />);
  expect(screen.queryByText("First idea")).toBeNull();
});
