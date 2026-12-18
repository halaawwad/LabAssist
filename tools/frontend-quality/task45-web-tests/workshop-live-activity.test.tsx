import React from "react";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
const request = vi.hoisted(() => vi.fn());
vi.mock("../../../shared/auth/web-session", () => ({
  apiMode: () => true,
  webClient: () => ({ authorizedRequest: request }),
}));
vi.mock("../../../frontend/workshop/src/i18n/i18nContext", () => ({
  useI18n: () => ({ language: "en", t: (key: string) => key, formatDate: (x: string) => x }),
}));
vi.mock("../../../frontend/workshop/src/components/PageHeader", () => ({
  PageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}));
vi.mock("../../../frontend/workshop/src/components/Modal", () => ({
  Modal: ({ children, footer }: { children: React.ReactNode; footer: React.ReactNode }) => (
    <section>
      {children}
      {footer}
    </section>
  ),
}));
import {
  LiveSupervisorNotes,
  LiveObservationDialog,
} from "../../../frontend/workshop/src/components/LiveWorkshopActivity";
const groups = [
  {
    id: "project",
    name: "Actual project",
    termName: "Current term",
    supervisors: [{ id: "supervisor", name: "Actual supervisor" }],
  },
];
beforeEach(() => {
  request.mockReset();
});
afterEach(() => cleanup());
it("shows server observations and receipt state instead of preview groups", async () => {
  request.mockResolvedValue([
    {
      id: "note",
      projectName: "Actual project",
      termName: "Current term",
      type: "positive",
      note: "Verified server observation",
      createdAt: "2026-12-18",
      supervisors: [{ id: "supervisor", name: "Actual supervisor", readAt: null }],
    },
  ]);
  render(<LiveSupervisorNotes />);
  expect(await screen.findByText("Verified server observation")).toBeTruthy();
  expect(screen.getByText("Actual project")).toBeTruthy();
  expect(screen.queryByText("Smart Door Lock")).toBeNull();
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "seen" } });
  expect(screen.queryByText("Verified server observation")).toBeNull();
});
it("loads actual supervisors, sends the selected project and closes only after successful persistence", async () => {
  request.mockImplementation(async (path: string) =>
    path.endsWith("/groups")
      ? groups
      : path.endsWith("/request-id")
        ? { id: "request" }
        : { id: "note" },
  );
  const closed = vi.fn();
  render(<LiveObservationDialog onClose={closed} />);
  await screen.findByRole("option", { name: "Actual project · Current term" });
  fireEvent.change(screen.getByRole("combobox", { name: "report.project" }), {
    target: { value: "project" },
  });
  expect(screen.getByText(/Actual supervisor/)).toBeTruthy();
  fireEvent.change(screen.getByRole("textbox", { name: "report.note" }), {
    target: { value: "The team completed the equipment return." },
  });
  fireEvent.click(screen.getByRole("button", { name: "report.send" }));
  await waitFor(() => expect(closed).toHaveBeenCalledTimes(1));
  expect(request).toHaveBeenCalledWith(
    "/workshop-activity/observations",
    "POST",
    expect.objectContaining({
      projectId: "project",
      requestId: "request",
      note: "The team completed the equipment return.",
    }),
  );
});
it("keeps a failed submission editable and retries with the same idempotency key", async () => {
  let fail = true;
  request.mockImplementation(async (path: string) => {
    if (path.endsWith("/groups")) return groups;
    if (path.endsWith("/request-id")) return { id: "same-request" };
    if (fail) throw Error("offline");
    return { id: "note" };
  });
  const closed = vi.fn();
  render(<LiveObservationDialog onClose={closed} />);
  await screen.findByRole("option", { name: "Actual project · Current term" });
  fireEvent.change(screen.getByRole("combobox", { name: "report.project" }), {
    target: { value: "project" },
  });
  fireEvent.change(screen.getByRole("textbox", { name: "report.note" }), {
    target: { value: "Keep my note after failure." },
  });
  fireEvent.click(screen.getByRole("button", { name: "report.send" }));
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(closed).not.toHaveBeenCalled();
  expect((screen.getByRole("textbox", { name: "report.note" }) as HTMLTextAreaElement).value).toBe(
    "Keep my note after failure.",
  );
  fail = false;
  fireEvent.click(screen.getByRole("button", { name: "report.send" }));
  await waitFor(() => expect(closed).toHaveBeenCalledTimes(1));
  const calls = request.mock.calls.filter((c) => c[1] === "POST");
  expect(calls.map((c) => c[2].requestId)).toEqual(["same-request", "same-request"]);
});
it("does not offer fake notes when the server is unavailable", async () => {
  request.mockRejectedValue(Error("offline"));
  render(<LiveSupervisorNotes />);
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.queryByText("Smart Door Lock")).toBeNull();
});
