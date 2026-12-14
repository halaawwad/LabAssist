import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { LabSidebarSection } from "../components/lab/LabSidebarSection";
afterEach(cleanup);
it("collapses sections independently and retains control values", () => {
  render(
    <>
      <LabSidebarSection title="Connections" count={2}>
        <input aria-label="Stored input" defaultValue="before" />
      </LabSidebarSection>
      <LabSidebarSection title="Issues" count={1} tone="error">
        Voltage conflict
      </LabSidebarSection>
    </>,
  );
  fireEvent.change(screen.getByLabelText("Stored input"), { target: { value: "edited" } });
  fireEvent.click(screen.getByRole("button", { name: /Connections/ }));
  expect(screen.getByRole("button", { name: /Connections/ }).getAttribute("aria-expanded")).toBe(
    "false",
  );
  expect(screen.getByRole("button", { name: /Issues/ }).getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: /Connections/ }));
  expect((screen.getByLabelText("Stored input") as HTMLInputElement).value).toBe("edited");
});
it("opens selected-part settings when a different part is selected", () => {
  const view = render(
    <LabSidebarSection title="Selection" initiallyOpen={false}>
      Controls
    </LabSidebarSection>,
  );
  expect(screen.getByRole("button").getAttribute("aria-expanded")).toBe("false");
  view.rerender(
    <LabSidebarSection title="Selection" initiallyOpen={false} revealKey="part-2">
      Controls
    </LabSidebarSection>,
  );
  expect(screen.getByRole("button").getAttribute("aria-expanded")).toBe("true");
});
