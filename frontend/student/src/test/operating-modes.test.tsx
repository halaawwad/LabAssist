import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { afterEach, it, expect, vi } from "vitest";
import { OperatingModesPanel } from "../components/lab/OperatingModesPanel";
afterEach(cleanup);
it("exposes an optional unpowered override without requiring pin or library selections", () => {
  const onChange = vi.fn();
  render(
    <OperatingModesPanel
      data={{ parts: [{ id: "uno", type: "arduino-uno", x: 0, z: 0, rot: 0 }], wires: [] }}
      value={{ virtualProfiles: true }}
      onChange={onChange}
      language="en"
    />,
  );
  const power = screen.getByLabelText("uno board power mode");
  expect((power as HTMLSelectElement).value).toBe("");
  fireEvent.change(power, { target: { value: "off" } });
  expect(onChange).toHaveBeenCalledWith({ virtualProfiles: true, boardPowerModes: { uno: "off" } });
  expect(screen.queryByLabelText("uno:D7 function")).toBeNull();
  expect((screen.getByLabelText("uno Arduino Servo AVR 1.2.2") as HTMLInputElement).checked).toBe(
    false,
  );
});
