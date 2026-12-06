import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { SavedProjectDrafts } from "../../../frontend/student/src/components/SavedProjectDrafts";
const request = vi.hoisted(() => vi.fn());
vi.mock("../../../shared/auth/web-session", () => ({
  webClient: () => ({ authorizedRequest: request }),
}));
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children, open }: any) => (open ? <div role="dialog">{children}</div> : null),
  DialogContent: ({ children }: any) => <div>{children}</div>,
  DialogDescription: ({ children }: any) => <p>{children}</p>,
  DialogHeader: ({ children }: any) => <header>{children}</header>,
  DialogTitle: ({ children }: any) => <h2>{children}</h2>,
}));
const props = () => ({
  projectId: "p",
  kind: "FINAL" as const,
  disabled: false,
  saveCurrent: vi.fn(async () => true),
  reset: vi.fn(async () => true),
  restore: vi.fn(async () => true),
});
beforeEach(() => {
  request.mockReset();
  request.mockImplementation(async (_path, method) =>
    method === "DELETE"
      ? { removed: true }
      : [{ id: "version1", name: "First idea", savedAt: "2026-12-06T10:00:00Z" }],
  );
});
describe("saved-draft removal controls", () => {
  it("requires confirmation and removes only the bookmark, without saving or restoring the current report", async () => {
    const p = props();
    render(<SavedProjectDrafts {...p} />);
    fireEvent.click(screen.getByRole("button", { name: "Saved drafts", exact: true }));
    await screen.findByText("First idea");
    fireEvent.click(screen.getByRole("button", { name: "Delete saved draft", exact: true }));
    expect(request).toHaveBeenCalledTimes(1);
    fireEvent.click(
      screen.getByRole("button", { name: "Confirm delete saved draft", exact: true }),
    );
    await waitFor(() => expect(screen.queryByText("First idea")).toBeNull());
    expect(request).toHaveBeenLastCalledWith(
      "/projects/p/report-workspaces/FINAL/drafts/version1",
      "DELETE",
    );
    expect(p.saveCurrent).not.toHaveBeenCalled();
    expect(p.restore).not.toHaveBeenCalled();
  });
  it("cancel preserves the idea and never calls DELETE", async () => {
    render(<SavedProjectDrafts {...props()} />);
    fireEvent.click(screen.getByRole("button", { name: "Saved drafts", exact: true }));
    await screen.findByText("First idea");
    fireEvent.click(screen.getByRole("button", { name: "Delete saved draft", exact: true }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true }));
    expect(screen.getByText("First idea")).toBeTruthy();
    expect(request).toHaveBeenCalledTimes(1);
  });
  it("keeps the row and explains a failed delete", async () => {
    render(<SavedProjectDrafts {...props()} />);
    fireEvent.click(screen.getByRole("button", { name: "Saved drafts", exact: true }));
    await screen.findByText("First idea");
    request.mockRejectedValueOnce(Error("Offline"));
    fireEvent.click(screen.getByRole("button", { name: "Delete saved draft", exact: true }));
    fireEvent.click(
      screen.getByRole("button", { name: "Confirm delete saved draft", exact: true }),
    );
    await screen.findByText(
      "Could not remove this saved draft. Your report and history are unchanged.",
    );
    expect(screen.getByText("First idea")).toBeTruthy();
  });
  it("does not offer enabled deletion while the team workspace is read-only", async () => {
    render(<SavedProjectDrafts {...props()} disabled />);
    fireEvent.click(screen.getByRole("button", { name: "Saved drafts", exact: true }));
    await screen.findByText("First idea");
    expect(
      (screen.getByRole("button", { name: "Delete saved draft", exact: true }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });
});
