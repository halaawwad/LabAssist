import React from "react";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { PresentationCanvas } from "../../../frontend/student/src/components/PresentationCanvas";
import { PresentationObjectTools } from "../../../frontend/student/src/components/PresentationObjectTools";
const f = vi.hoisted(() => ({ objects: [] as any[] }));
vi.mock("@/lib/presentationScene", async (original) => ({
  ...(await original<any>()),
  slideScene: () => ({ objects: f.objects, height: 540, background: "#ffffff" }),
}));
const text = () => ({
  id: "title",
  kind: "text",
  text: "Measured results",
  x: 100,
  y: 100,
  w: 200,
  h: 80,
});
const canvas = (extra: any = {}) => ({
  deck: {} as any,
  slide: {} as any,
  editable: true,
  selectedId: "title",
  onSelect: vi.fn(),
  onChange: vi.fn(),
  ...extra,
});
const tools = (object: any = text(), extra: any = {}) => ({
  object,
  onChange: vi.fn(),
  onCopy: vi.fn(),
  onDelete: vi.fn(),
  onReset: vi.fn(),
  ...extra,
});
beforeEach(() => {
  f.objects = [text()];
  vi.stubGlobal("PointerEvent", MouseEvent);
  HTMLElement.prototype.setPointerCapture = vi.fn();
  HTMLElement.prototype.hasPointerCapture = vi.fn(() => true);
  HTMLElement.prototype.releasePointerCapture = vi.fn();
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: 960,
    bottom: 540,
    width: 960,
    height: 540,
    toJSON() {},
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it("moves a selected object only after a real drag and cancels interrupted movement", () => {
  const p = canvas();
  const { container } = render(<PresentationCanvas {...p} />);
  const object = screen.getByRole("button", { name: "Select text: Measured results" }),
    root = container.firstChild as HTMLElement;
  fireEvent.focus(object);
  expect(p.onSelect).toHaveBeenCalledWith("title");
  fireEvent.pointerMove(root, { clientX: 90, clientY: 90 });
  fireEvent.pointerUp(root);
  expect(p.onChange).not.toHaveBeenCalled();
  fireEvent.pointerDown(object, { button: 0, clientX: 100, clientY: 100 });
  fireEvent.pointerMove(root, { clientX: 101, clientY: 100 });
  fireEvent.pointerUp(root);
  expect(p.onChange).not.toHaveBeenCalled();
  fireEvent.pointerDown(object, { button: 0, clientX: 100, clientY: 100 });
  fireEvent.pointerMove(root, { clientX: 150, clientY: 130 });
  fireEvent.pointerUp(root);
  expect(p.onChange).toHaveBeenCalledWith("title", { x: 150, y: 130, w: 200, h: 80 });
  p.onChange.mockClear();
  fireEvent.pointerDown(object, { button: 0, clientX: 100, clientY: 100 });
  fireEvent.pointerMove(root, { clientX: 5000, clientY: 5000 });
  fireEvent.pointerCancel(root);
  expect(p.onChange).not.toHaveBeenCalled();
  fireEvent.pointerDown(root);
  expect(p.onSelect).toHaveBeenLastCalledWith(null);
});
it.each(["nw", "ne", "sw", "se"])(
  "resizes from %s and constrains dimensions with Shift",
  (corner) => {
    const p = canvas();
    const { container } = render(<PresentationCanvas {...p} />);
    fireEvent.pointerDown(screen.getByRole("button", { name: "Resize " + corner }), {
      button: 0,
      clientX: 100,
      clientY: 100,
    });
    fireEvent.pointerMove(container.firstChild as HTMLElement, {
      clientX: 140,
      clientY: 120,
      shiftKey: true,
    });
    fireEvent.pointerUp(container.firstChild as HTMLElement);
    const patch = p.onChange.mock.calls[0][1];
    expect(patch.w).toBeGreaterThanOrEqual(20);
    expect(patch.h).toBeGreaterThanOrEqual(20);
    expect(patch.w / patch.h).toBeCloseTo(2.5);
  },
);
it("supports bounded keyboard moves and deletion but never edits while typing or locked", () => {
  const p = canvas();
  const v = render(<PresentationCanvas {...p} />);
  const root = v.container.firstChild as HTMLElement;
  for (const key of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"])
    fireEvent.keyDown(root, { key, shiftKey: true });
  expect(p.onChange).toHaveBeenCalledTimes(4);
  fireEvent.keyDown(root, { key: "Delete" });
  expect(p.onChange).toHaveBeenLastCalledWith("title", { hidden: true });
  fireEvent.keyDown(root, { key: "a" });
  const input = document.createElement("input");
  root.append(input);
  fireEvent.keyDown(input, { key: "Delete" });
  expect(p.onChange).toHaveBeenCalledTimes(5);
  v.rerender(<PresentationCanvas {...p} editable={false} />);
  fireEvent.keyDown(root, { key: "Delete" });
  expect(p.onChange).toHaveBeenCalledTimes(5);
  v.rerender(<PresentationCanvas {...p} selectedId={null} />);
  fireEvent.keyDown(root, { key: "Delete" });
  expect(p.onChange).toHaveBeenCalledTimes(5);
});
it("renders text, image and locked ellipse designs in read-only miniature form", () => {
  f.objects = [
    {
      ...text(),
      bold: true,
      rotation: 15,
      fill: "#abcabc",
      stroke: "#333333",
      font: "Georgia",
      align: "center",
    },
    { id: "image", kind: "image", x: 0, y: 0, w: 40, h: 40, src: "x.png" },
    {
      id: "shape",
      kind: "shape",
      x: 0,
      y: 0,
      w: 40,
      h: 40,
      fill: "#ff0000",
      geometry: "ellipse",
      locked: true,
    },
  ];
  const p = canvas({ mini: true, editable: false });
  render(<PresentationCanvas {...p} />);
  expect(screen.getByAltText("Presentation visual")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});
it("edits every text property and invokes element actions", () => {
  const p = tools();
  render(<PresentationObjectTools {...p} />);
  for (const [label, value, patch] of [
    ["Element x", "50", { x: 50 }],
    ["Element y", "60", { y: 60 }],
    ["Element w", "0", { w: 20 }],
    ["Element h", "90", { h: 90 }],
    ["Element rotation", "300", { rotation: 180 }],
    ["Selected text", "New text", { text: "New text" }],
    ["Text font", "Georgia", { font: "Georgia" }],
    ["Text size", "500", { size: 160 }],
    ["Text color", "#aabbcc", { color: "#aabbcc" }],
    ["Text alignment", "right", { align: "right" }],
  ] as any[]) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
    expect(p.onChange).toHaveBeenLastCalledWith(patch);
  }
  fireEvent.change(screen.getByLabelText("Element x"), { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "B" }));
  expect(p.onChange).toHaveBeenLastCalledWith({ bold: true });
  fireEvent.click(screen.getByRole("button", { name: "Bring forward" }));
  expect(p.onChange).toHaveBeenLastCalledWith({ z: 110 });
  fireEvent.click(screen.getByRole("button", { name: "Send backward" }));
  expect(p.onChange).toHaveBeenLastCalledWith({ z: -90 });
  for (const [name, fn] of [
    ["Duplicate element", p.onCopy],
    ["Delete element", p.onDelete],
    ["Reset element layout", p.onReset],
  ] as const) {
    fireEvent.click(screen.getByRole("button", { name }));
    expect(fn).toHaveBeenCalledOnce();
  }
});
it.each([
  { id: "photo", kind: "image", fit: "contain" },
  { id: "box", kind: "shape", fill: "transparent" },
  { id: "text2", kind: "text", text: "custom", font: "Georgia", size: 20, bold: true, source: {} },
])("handles nondefault element type $kind", (object) => {
  const p = tools({ ...text(), ...object });
  render(<PresentationObjectTools {...p} />);
  if (object.kind === "image") {
    fireEvent.change(screen.getByLabelText("Image fitting"), { target: { value: "cover" } });
    expect(p.onChange).toHaveBeenLastCalledWith({ fit: "cover" });
  } else if (object.kind === "shape") {
    fireEvent.change(screen.getByLabelText("Shape fill"), { target: { value: "#00ff00" } });
    expect(p.onChange).toHaveBeenLastCalledWith({ fill: "#00ff00" });
  } else expect(screen.getByLabelText("Selected text").getAttribute("maxlength")).toBe("20000");
});
it("does not expose editable controls without a selection, for locked artwork or read-only documents", () => {
  const p = tools(null);
  const v = render(<PresentationObjectTools {...p} />);
  expect(screen.getByText(/Select text or an image/)).toBeTruthy();
  v.rerender(<PresentationObjectTools {...tools({ ...text(), locked: true })} />);
  expect(screen.queryByLabelText("Selected text")).toBeNull();
  v.rerender(<PresentationObjectTools {...tools(text(), { locked: true, canReset: false })} />);
  expect(
    (screen.getByRole("button", { name: "Reset element layout" }) as HTMLButtonElement).disabled,
  ).toBe(true);
  expect((screen.getByLabelText("Selected text") as HTMLTextAreaElement).disabled).toBe(true);
});
