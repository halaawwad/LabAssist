import React, { useImperativeHandle, forwardRef } from "react";
import { render, screen, fireEvent, act, cleanup } from "@testing-library/react";
import { it, expect, vi, afterEach, beforeEach } from "vitest";
import { SlideReorderStrip } from "../../../mobile/src/native/reports/SlideReorderStrip";
const f = vi.hoisted(() => ({ pans: [] as any[], scroll: vi.fn() }));
vi.mock("@report-native-primitives", () => ({
  PanResponder: {
    create: (handlers: any) => {
      f.pans.push(handlers);
      return { panHandlers: {} };
    },
  },
  View: forwardRef(
    ({ children, onLayout, onAccessibilityAction, accessibilityLabel, style }: any, ref) => {
      useImperativeHandle(ref, () => ({ measureInWindow: (cb: any) => cb(10, 0, 320) }));
      return (
        <div aria-label={accessibilityLabel}>
          <button
            aria-label={accessibilityLabel ? accessibilityLabel + " later" : "measure"}
            onClick={() => {
              onLayout?.();
              onAccessibilityAction?.({ nativeEvent: { actionName: "increment" } });
            }}
          />
          <button
            aria-label={accessibilityLabel ? accessibilityLabel + " earlier" : "unused"}
            onClick={() => onAccessibilityAction?.({ nativeEvent: { actionName: "decrement" } })}
          />
          {children}
        </div>
      );
    },
  ),
  ScrollView: forwardRef(({ children, onScroll }: any, ref) => {
    useImperativeHandle(ref, () => ({ scrollTo: f.scroll }));
    return (
      <div>
        <button onClick={() => onScroll({ nativeEvent: { contentOffset: { x: 495 } } })}>
          Scroll strip
        </button>
        {children}
      </div>
    );
  }),
}));
vi.mock("@/components", () => ({ AppText: ({ children }: any) => <span>{children}</span> }));
vi.mock("@/components/TouchTarget", () => ({
  TouchTarget: ({ children, onPress, accessibilityLabel }: any) => (
    <button aria-label={accessibilityLabel} onClick={onPress}>
      {children}
    </button>
  ),
}));
vi.mock("lucide-react-native", () => ({ GripVertical: () => null }));
const props = () => ({
  slides: Array.from({ length: 10 }, (_, i) => ({ id: String(i), title: "Slide " + i })),
  selected: 9,
  editable: true,
  onSelect: vi.fn(),
  onMove: vi.fn(),
  renderSlide: (i: number) => <span>Preview {i}</span>,
});
beforeEach(() => {
  f.pans = [];
  f.scroll.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
it("supports direct selection and touch dragging tenth to fourth", () => {
  const p = props();
  render(<SlideReorderStrip {...p} />);
  fireEvent.click(screen.getByRole("button", { name: "Select slide 4" }));
  expect(p.onSelect).toHaveBeenCalledWith(3);
  fireEvent.click(screen.getAllByRole("button", { name: "measure" })[0]);
  act(() => f.pans[9].onPanResponderGrant({ nativeEvent: { pageX: 520 } }));
  act(() => f.pans[9].onPanResponderMove(null, { moveX: 515 }));
  expect(screen.getByText("Slide 10 → 4")).toBeTruthy();
  expect(p.onMove).not.toHaveBeenCalled();
  act(() => f.pans[9].onPanResponderRelease());
  expect(p.onMove).toHaveBeenCalledWith(9, 3);
});
it("cancels interrupted gestures and prevents writes when locked during drag", () => {
  const p = props();
  const v = render(<SlideReorderStrip {...p} />);
  act(() => f.pans[0].onPanResponderGrant({ nativeEvent: { pageX: 200 } }));
  act(() => f.pans[0].onPanResponderTerminate());
  expect(p.onMove).not.toHaveBeenCalled();
  act(() => f.pans[0].onPanResponderGrant({ nativeEvent: { pageX: 200 } }));
  v.rerender(<SlideReorderStrip {...p} editable={false} />);
  act(() => f.pans[0].onPanResponderRelease());
  expect(p.onMove).not.toHaveBeenCalled();
  expect(screen.queryByLabelText("Move slide 1")).toBeNull();
});
it("scrolls at the strip edge while dragging so distant positions remain reachable", () => {
  vi.useFakeTimers();
  const p = props();
  render(<SlideReorderStrip {...p} />);
  fireEvent.click(screen.getAllByRole("button", { name: "measure" })[0]);
  act(() => f.pans[0].onPanResponderGrant({ nativeEvent: { pageX: 325 } }));
  act(() => vi.advanceTimersByTime(350));
  expect(f.scroll).toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Scroll strip" }));
  act(() => f.pans[0].onPanResponderMove(null, { moveX: 100 }));
  act(() => f.pans[0].onPanResponderRelease());
  expect(p.onMove).toHaveBeenCalledWith(0, 3);
});
it("offers bounded screen-reader reorder actions without a touch gesture", () => {
  const p = props();
  render(<SlideReorderStrip {...p} />);
  fireEvent.click(screen.getByRole("button", { name: "Move slide 1 earlier" }));
  expect(p.onMove).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Move slide 1 later" }));
  expect(p.onMove).toHaveBeenCalledWith(0, 1);
  expect(f.pans[0].onStartShouldSetPanResponder()).toBe(true);
  expect(f.pans[0].onMoveShouldSetPanResponder()).toBe(true);
  expect(f.pans[0].onPanResponderTerminationRequest()).toBe(false);
});

it("scrolls back toward earlier slides and cancels without committing a different order", () => {
  vi.useFakeTimers();
  const p = props();
  render(<SlideReorderStrip {...p} />);
  fireEvent.click(screen.getAllByRole("button", { name: "measure" })[0]);
  fireEvent.click(screen.getByRole("button", { name: "Scroll strip" }));
  act(() => f.pans[9].onPanResponderGrant({ nativeEvent: { pageX: 15 } }));
  act(() => vi.advanceTimersByTime(175));
  expect(f.scroll).toHaveBeenCalledWith(
    expect.objectContaining({ x: expect.any(Number), animated: false }),
  );
  expect(f.scroll.mock.calls[0][0].x).toBeLessThan(495);
  act(() => f.pans[9].onPanResponderTerminate());
  expect(p.onMove).not.toHaveBeenCalled();
});
it("does not auto-scroll a stationary central drag or reorder a slide dropped in the same place", () => {
  vi.useFakeTimers();
  const p = props();
  render(<SlideReorderStrip {...p} />);
  fireEvent.click(screen.getAllByRole("button", { name: "measure" })[0]);
  act(() => f.pans[1].onPanResponderGrant({ nativeEvent: { pageX: 200 } }));
  act(() => vi.advanceTimersByTime(175));
  expect(f.scroll).not.toHaveBeenCalled();
  act(() => f.pans[1].onPanResponderRelease());
  expect(p.onMove).not.toHaveBeenCalled();
});
