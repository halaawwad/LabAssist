import type { LiveFinding } from "../../../../shared/circuits/electrical-live";
import type { WiringReview } from "../../../../shared/contracts/circuit-advisory";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { afterEach, it, expect, vi } from "vitest";
import { WiringConnections } from "../components/lab/WiringConnections";
import { CATALOG_MAP } from "../lib/lab/catalog";
afterEach(cleanup);
it("shows firmware guidance inside operating notes without counting it as unresolved or recolouring the student wire", () => {
  const data = {
    parts: [
      { id: "u", type: "arduino-uno", x: 0, z: 0, rot: 0 },
      { id: "s", type: "sg90", x: 0, z: 0, rot: 0 },
    ],
    wires: [
      {
        id: "signal",
        from: { partId: "u", pin: 8 },
        to: { partId: "s", pin: 2 },
        color: "#abcdef",
      },
    ],
  };
  const f = {
    id: "pulse-note",
    code: "SERVO_TIMING",
    severity: "information",
    state: "incomplete",
    confidence: "needs_information",
    partIds: ["u", "s"],
    wireIds: ["signal"],
    pins: [],
    evidenceIds: [],
    corrections: [],
    title: "Servo pulse timing",
    reason: "A supported output can generate servo pulses.",
    effect: "Operation is not established.",
    action: "Use appropriate pulses.",
  } as LiveFinding;
  const { container } = render(
    <WiringConnections
      data={data}
      findings={[f]}
      review={{ findings: [f] } as unknown as WiringReview}
      language="en"
      onSelect={() => {}}
    />,
  );
  expect(container.querySelector('[data-wire-id="signal"]')?.getAttribute("data-status")).toBe(
    "information",
  );
  expect(screen.getByRole("button", { name: "0 Unresolved" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Select connection 1:/ }));
  expect(container.querySelector(".lab-unresolved-connection")).toBeNull();
  expect(container.querySelector('[data-diagnostic-kind="operating-note"]')?.textContent).toContain(
    "not a wiring fault",
  );
  expect(data.wires[0]!.color).toBe("#abcdef");
});
it("lists exact endpoint names and selects the real wire without mutating it", () => {
  const d = {
    parts: [
      { id: "u", type: "arduino-uno", x: 0, z: 0, rot: 0 },
      { id: "b", type: "power-source", x: 2, z: 0, rot: 0 },
    ],
    wires: [
      {
        id: "original-wire",
        from: {
          partId: "u",
          pin: CATALOG_MAP["arduino-uno"]!.pins.findIndex((p) => p.name === "5V"),
        },
        to: { partId: "b", pin: 0 },
        color: "#e5484d",
      },
    ],
  };
  const before = structuredClone(d),
    select = vi.fn();
  render(
    <WiringConnections data={d} selectedWire="original-wire" onSelect={select} language="mixed" />,
  );
  expect(screen.getByText("5V")).toBeTruthy();
  expect(screen.getByText("PLUS")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /حدد التوصيل/ }));
  expect(select).toHaveBeenCalledWith("original-wire");
  expect(d).toEqual(before);
});
it("shows an empty state without wire type or gauge controls", () => {
  render(<WiringConnections data={{ parts: [], wires: [] }} onSelect={() => {}} language="en" />);
  expect(screen.getByText(/No wires yet/)).toBeTruthy();
  expect(screen.queryByLabelText("Wire type")).toBeNull();
  expect(screen.queryByLabelText("Power wire gauge")).toBeNull();
});

it("keeps unreviewed connections grey, independent of the custom wire colour", () => {
  const data = {
    parts: [
      { id: "u", type: "arduino-uno", x: 0, z: 0, rot: 0 },
      { id: "s", type: "sg90", x: 0, z: 0, rot: 0 },
    ],
    wires: [
      { id: "w", from: { partId: "u", pin: 0 }, to: { partId: "s", pin: 0 }, color: "#abcdef" },
    ],
  };
  const { container } = render(<WiringConnections data={data} language="en" onSelect={() => {}} />);
  expect(container.querySelector('[data-wire-id="w"]')?.getAttribute("data-status")).toBe(
    "unresolved",
  );
  expect(data.wires[0]!.color).toBe("#abcdef");
});
it("counts a shared fault once while marking each relevant connection red", () => {
  const data = {
    parts: [{ id: "b", type: "power-source", x: 0, z: 0, rot: 0 }],
    wires: [
      { id: "w1", from: { partId: "b", pin: 0 }, to: { partId: "b", pin: 1 }, color: "#abcdef" },
      { id: "w2", from: { partId: "b", pin: 0 }, to: { partId: "b", pin: 1 }, color: "#123456" },
    ],
  };
  const finding = {
    id: "root-short",
    code: "SHORT_SOURCE",
    title: "One root short",
    reason: "Conductive path shorts source",
    effect: "Overcurrent possible",
    action: "Remove short",
    severity: "error" as const,
    state: "confirmed" as const,
    confidence: "supported_rule" as const,
    partIds: ["b"],
    wireIds: ["w1", "w2"],
    pins: ["b:PLUS", "b:MINUS"],
    evidenceIds: [],
    corrections: [],
  };
  const { container } = render(
    <WiringConnections data={data} language="en" onSelect={() => {}} findings={[finding]} />,
  );
  expect(container.querySelectorAll('li[data-status="error"]')).toHaveLength(2);
  expect(screen.getByRole("button", { name: "1 Error" })).toBeTruthy();
  expect(screen.queryByText("One root short")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Select connection 1:/ }));
  expect(screen.getByText("One root short")).toBeTruthy();
  expect(screen.getByText("Conductive path shorts source")).toBeTruthy();
  expect(data.wires.map((w) => w.color)).toEqual(["#abcdef", "#123456"]);
});
it("external wire selection expands the corresponding card", () => {
  const data = {
    parts: [{ id: "b", type: "power-source", x: 0, z: 0, rot: 0 }],
    wires: [
      { id: "w1", from: { partId: "b", pin: 0 }, to: { partId: "b", pin: 1 }, color: "#abcdef" },
    ],
  };
  const { rerender } = render(<WiringConnections data={data} language="en" onSelect={() => {}} />);
  rerender(<WiringConnections data={data} selectedWire="w1" language="en" onSelect={() => {}} />);
  expect(
    screen.getByRole("button", { name: /Select connection 1:/ }).getAttribute("aria-expanded"),
  ).toBe("true");
});

it("keeps reviewed calculation guidance blue and excludes it from unresolved counts without hiding a missing budget", () => {
  const data = {
    parts: [{ id: "s", type: "power-source", x: 0, z: 0, rot: 0 }],
    wires: [
      { id: "w", from: { partId: "s", pin: 0 }, to: { partId: "s", pin: 1 }, color: "#abcdef" },
    ],
  };
  const base = {
    id: "calculation",
    code: "MODULE_COIL_DC",
    title: "Known winding calculation",
    reason: "Documented DC estimate",
    effect: "Static only",
    action: "Check conditions",
    severity: "information",
    state: "conditional",
    confidence: "supported_rule",
    partIds: ["s"],
    wireIds: ["w"],
    pins: ["s:PLUS"],
    evidenceIds: [],
    corrections: [],
  } as LiveFinding;
  const props = {
    data,
    selectedWire: "w",
    language: "en" as const,
    onSelect: () => {},
    review: {
      engineVersion: "fixture",
      graphHash: "fixture",
      status: "needs_information",
      findings: [],
      evidence: [],
      coverage: { parts: 1, wires: 1, unverifiedModels: [] },
      ai: { status: "not_requested", focusIds: [] },
      scopeNote: "Synthetic UI fixture",
    } satisfies WiringReview,
  };
  const { container, rerender } = render(<WiringConnections {...props} findings={[base]} />);
  expect(screen.getByRole("button", { name: "0 Unresolved" })).toBeTruthy();
  expect(container.querySelector('[data-wire-id="w"]')?.getAttribute("data-status")).toBe(
    "information",
  );
  expect(
    container.querySelector('[data-diagnostic-code="MODULE_COIL_DC"]')?.getAttribute("data-status"),
  ).toBe("information");
  rerender(
    <WiringConnections
      {...props}
      findings={[base, { ...base, id: "budget", code: "POWER_BUDGET", title: "Capacity missing" }]}
    />,
  );
  expect(screen.getByRole("button", { name: "1 Unresolved" })).toBeTruthy();
  expect(container.querySelector('[data-wire-id="w"]')?.getAttribute("data-status")).toBe(
    "unresolved",
  );
  expect(data.wires[0]!.color).toBe("#abcdef");
});
