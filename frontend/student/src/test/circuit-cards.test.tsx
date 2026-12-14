import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
const fixture = vi.hoisted(() => {
  const data = { parts: [], wires: [] };
  return {
    readOnly: true,
    archiveLoading: false,
    archiveError: "",
    project: {
      name: "Archive",
      circuits: [
        {
          id: "cart",
          name: "Cart bench",
          updated: 1,
          data,
          versions: [
            {
              id: "new",
              label: "Motor added",
              date: 2,
              data: { parts: [{ id: "p", type: "dc-motor", x: 0, z: 0, rot: 0 }], wires: [] },
            },
            { id: "old", label: "Initial", date: 1, data },
          ],
        },
      ],
    },
    openSavedCircuit: vi.fn(),
  };
});
vi.mock("@/lib/lab/useProject", () => ({ useProject: () => fixture }));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }));
vi.mock("@/components/WorkspaceSidebar", () => ({ WorkspaceSidebar: () => null }));
vi.mock("@/lib/lab/engine", () => ({
  LabEngine: class {
    setData() {}
    resetView() {}
    captureThumbnail() {
      return "data:image/png;base64,";
    }
    dispose() {}
  },
}));
import { MyCircuits } from "../components/lab/MyCircuits";
afterEach(() => cleanup());
it("makes version cards direct links, with no lower versions list", () => {
  render(<MyCircuits />);
  const old = screen.getByRole("link", { name: /Open Cart bench, version 1: Initial/ });
  const latest = screen.getByRole("link", { name: /Open Cart bench, version 2: Motor added/ });
  expect(old.getAttribute("href")).toBe("/lab?circuit=cart&version=old");
  expect(latest.getAttribute("href")).toBe("/lab?circuit=cart&version=new");
  expect(screen.queryByText("Saved versions")).toBeNull();
  fireEvent.mouseEnter(screen.getByRole("group", { name: "Cart bench version cards" }));
  expect(
    screen
      .getByRole("button", { name: "Browse Cart bench version cards" })
      .getAttribute("aria-expanded"),
  ).toBe("true");
  expect(screen.queryByText("Saved versions")).toBeNull();
});
