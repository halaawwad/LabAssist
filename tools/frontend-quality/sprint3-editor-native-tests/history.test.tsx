import React from "react";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { ReportHistory } from "../../../mobile/src/native/reports/ReportHistory";
const f = vi.hoisted(() => ({ history: vi.fn(), restore: vi.fn(), live: true }));
vi.mock("@/components", () => ({
  AppText: ({ children, accessibilityRole }: any) => (
    <span role={accessibilityRole}>{children}</span>
  ),
  Button: ({ title, onPress, disabled }: any) => (
    <button disabled={disabled} onClick={onPress}>
      {title}
    </button>
  ),
}));
vi.mock("@/components/MobileKit", () => ({
  Panel: ({ children }: any) => <div>{children}</div>,
  SheetHeader: ({ title, onClose }: any) => (
    <header>
      <h2>{title}</h2>
      <button onClick={onClose}>Close history</button>
    </header>
  ),
  useCopy: () => (en: string) => en,
  kit: { stack: {} },
}));
vi.mock("@/components/MobileModal", () => ({
  MobileModal: ({ visible, children, onRequestClose }: any) =>
    visible ? (
      <section role="dialog">
        <button onClick={onRequestClose}>Dismiss sheet</button>
        {children}
      </section>
    ) : null,
}));
vi.mock("../../../mobile/src/native/reports/liveProjectReports", () => ({
  useLiveReportHistory: () => (f.live ? { history: f.history, restore: f.restore } : null),
}));
beforeEach(() => {
  f.live = true;
  f.history.mockReset().mockResolvedValue({
    items: [{ id: "v2", number: 2, savedAt: "2026-12-06T10:00:00Z" }],
    nextBefore: null,
  });
  f.restore.mockReset().mockResolvedValue(true);
});
afterEach(cleanup);
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name, exact: true }));
it("requires selection and confirmation and notifies the parent after restoring", async () => {
  const done = vi.fn();
  render(<ReportHistory reportId="p:final" editable onRestored={done} />);
  click("Version history");
  await screen.findByText(/Version 2 ·/);
  click("Restore");
  expect(f.restore).not.toHaveBeenCalled();
  click("Confirm restore");
  await waitFor(() => expect(f.restore).toHaveBeenCalledWith("p:final", "v2"));
  expect(done).toHaveBeenCalledOnce();
  expect(screen.queryByRole("dialog")).toBeNull();
});
it("does not report success when restore is not confirmed", async () => {
  f.restore.mockResolvedValue(false);
  render(<ReportHistory reportId="p:final" editable />);
  click("Version history");
  await screen.findByText(/Version 2 ·/);
  click("Restore");
  click("Confirm restore");
  await screen.findByText(
    "Restore was not confirmed. Reload and retry; your earlier versions are preserved.",
  );
  expect(screen.getByRole("dialog")).toBeTruthy();
});
it("appends older pages without losing newer entries and supports closing/reopening", async () => {
  f.history
    .mockResolvedValueOnce({
      items: [{ id: "v2", number: 2, savedAt: "2026-12-06T10:00:00Z" }],
      nextBefore: 2,
    })
    .mockResolvedValueOnce({
      items: [{ id: "v1", number: 1, savedAt: "2026-12-05T10:00:00Z" }],
      nextBefore: null,
    });
  render(<ReportHistory reportId="p:presentation" editable />);
  click("Version history");
  await screen.findByRole("button", { name: "Load older versions" });
  click("Load older versions");
  await screen.findByText(/Version 1 ·/);
  expect(screen.getByText(/Version 2 ·/)).toBeTruthy();
  expect(f.history).toHaveBeenLastCalledWith("p:presentation", 2);
  click("Close history");
  expect(screen.queryByRole("dialog")).toBeNull();
  click("Version history");
  await screen.findByText(/Version 2 ·/);
  click("Dismiss sheet");
  expect(screen.queryByRole("dialog")).toBeNull();
});
it("retries failed reads and explains an empty history", async () => {
  f.history
    .mockRejectedValueOnce(Error("offline"))
    .mockResolvedValueOnce({ items: [], nextBefore: null });
  render(<ReportHistory reportId="p:final" editable />);
  click("Version history");
  await screen.findByText("Could not load version history. Retry.");
  click("Retry");
  await screen.findByText("No saved versions yet.");
});
it("archives keep history visible without restore actions; no live provider has no action", async () => {
  const v = render(<ReportHistory reportId="p:final" editable={false} />);
  click("Version history");
  await screen.findByText(/Version 2 ·/);
  expect(
    screen.getByText("View only. Restoring is available to the team while editing is open."),
  ).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Restore" })).toBeNull();
  f.live = false;
  v.rerender(<ReportHistory reportId="p:final" editable />);
  expect(screen.queryByRole("button", { name: "Version history" })).toBeNull();
});
