import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { it, expect, vi, afterEach } from "vitest";
import { ReportHistoryDialog } from "../../../frontend/student/src/components/ReportHistoryDialog";
afterEach(cleanup);
const versions = {
  items: [
    { id: "older", number: 2, revision: 1, savedAt: "2026-12-01T12:00:00Z" },
    { id: "first", number: 1, revision: 0, savedAt: "2026-11-30T12:00:00Z" },
  ],
  nextBefore: null,
};
it("makes selection and confirmation explicit, restoring only the chosen version", async () => {
  const restore = vi.fn(async () => true),
    restored = vi.fn();
  render(
    <ReportHistoryDialog
      load={async () => versions}
      restore={restore}
      canRestore
      onRestored={restored}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Version history" }));
  const rows = await screen.findAllByRole("button", { name: "Restore", exact: true });
  fireEvent.click(rows[0]);
  expect(restore).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Confirm restore · Version 2" }));
  await waitFor(() => expect(restored).toHaveBeenCalled());
  expect(restore).toHaveBeenCalledWith("older");
  expect(screen.queryByRole("dialog")).toBeNull();
});
it.each([false, "throw"])(
  "shows an unsuccessful restore without reporting success %s",
  async (state) => {
    const restored = vi.fn();
    render(
      <ReportHistoryDialog
        load={async () => versions}
        restore={async () => {
          if (state === "throw") throw Error("offline");
          return false;
        }}
        canRestore
        onRestored={restored}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Version history" }));
    fireEvent.click((await screen.findAllByRole("button", { name: "Restore", exact: true }))[0]);
    fireEvent.click(screen.getByRole("button", { name: "Confirm restore · Version 2" }));
    await screen.findByRole("alert");
    expect(restored).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeTruthy();
  },
);
it("does not offer an enabled restore on a locked report", async () => {
  render(<ReportHistoryDialog load={async () => versions} restore={vi.fn()} canRestore={false} />);
  fireEvent.click(screen.getByRole("button", { name: "Version history" }));
  expect(
    (await screen.findAllByRole("button", { name: "Restore", exact: true }))[0],
  ).toBeDisabled();
});

vi.mock('../../../frontend/student/src/components/ui/dialog',()=>({Dialog:({open,children}:any)=>open?<div role="dialog">{children}</div>:null,DialogContent:({children}:any)=><div>{children}</div>,DialogHeader:({children}:any)=><header>{children}</header>,DialogTitle:({children}:any)=><h2>{children}</h2>,DialogDescription:({children}:any)=><p>{children}</p>}));
