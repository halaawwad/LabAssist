import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { afterEach, it, expect, vi } from "vitest";
import { useState } from "react";
import { WireColorPicker } from "../components/lab/WireColorPicker";
afterEach(cleanup);
it("changes selection and exposes exactly one pressed color", () => {
  function Host() {
    const [value, set] = useState("#e5484d");
    return <WireColorPicker value={value} onChange={set} />;
  }
  render(<Host />);
  fireEvent.click(screen.getByRole("button", { name: "Wire color #3e9bf0" }));
  expect(
    screen.getByRole("button", { name: "Wire color #3e9bf0" }).getAttribute("aria-pressed"),
  ).toBe("true");
  expect(
    screen.getByRole("button", { name: "Wire color #e5484d" }).getAttribute("aria-pressed"),
  ).toBe("false");
  expect(
    screen.getAllByRole("button").filter((b) => b.getAttribute("aria-pressed") === "true"),
  ).toHaveLength(1);
});
it("does not modify a read-only wire", () => {
  const change = vi.fn();
  render(<WireColorPicker value="#e5484d" onChange={change} disabled />);
  fireEvent.click(screen.getByRole("button", { name: "Wire color #3e9bf0" }));
  expect(change).not.toHaveBeenCalled();
});
