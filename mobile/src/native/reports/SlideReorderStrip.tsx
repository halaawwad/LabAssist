import {
  useEffect,
  useLayoutEffect,
  useCallback,
  useRef,
  useState,
  type ReactNode,
  type ComponentRef,
} from "react";
import { PanResponder, ScrollView, View } from "react-native";
import { GripVertical } from "lucide-react-native";
import { AppText } from "@/components";
import { TouchTarget } from "@/components/TouchTarget";
import { slideDropIndex } from "../../../../shared/reports/slide-order";
const itemWidth = 165;
export function SlideReorderStrip({
  slides,
  selected,
  editable,
  onSelect,
  onMove,
  renderSlide,
}: {
  slides: { id: string; title: string }[];
  selected: number;
  editable: boolean;
  onSelect: (i: number) => void;
  onMove: (from: number, to: number) => void;
  renderSlide: (i: number) => ReactNode;
}) {
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null),
    container = useRef<ComponentRef<typeof View>>(null);
  const layout = useRef({ x: 0, width: 320, offset: 0 }),
    active = useRef<{ from: number; to: number; x: number } | null>(null);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const latest = useRef({ editable, onMove, count: slides.length });
  useLayoutEffect(() => {
    latest.current = { editable, onMove, count: slides.length };
  }, [editable, onMove, slides.length]);
  const preview = useCallback((x: number) => {
    const a = active.current;
    if (!a) return;
    a.x = x;
    a.to = slideDropIndex(
      x,
      layout.current.x,
      layout.current.offset,
      latest.current.count,
      itemWidth,
    );
    setDrag({ from: a.from, to: a.to });
  }, []);
  const finish = useCallback((commit: boolean) => {
    const a = active.current;
    active.current = null;
    setDrag(null);
    if (commit && a && latest.current.editable && a.from !== a.to)
      latest.current.onMove(a.from, a.to);
  }, []);
  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    const timer = setInterval(() => {
      const a = active.current;
      if (!a) return;
      const l = layout.current;
      const direction = a.x < l.x + 36 ? -1 : a.x > l.x + l.width - 36 ? 1 : 0;
      if (!direction) return;
      const offset = Math.max(
        0,
        Math.min(latest.current.count * itemWidth - l.width, l.offset + direction * 14),
      );
      if (offset === l.offset) return;
      l.offset = offset;
      scroll.current?.scrollTo({ x: offset, animated: false });
      preview(a.x);
    }, 35);
    return () => clearInterval(timer);
  }, [dragging, preview]);
  useEffect(() => {
    if (editable) return;
    active.current = null;
    const cancellation = setTimeout(() => finish(false), 0);
    return () => clearTimeout(cancellation);
  }, [editable, finish]);
  return (
    <View
      ref={container}
      onLayout={() =>
        container.current?.measureInWindow((x, _y, width) => {
          layout.current.x = x;
          layout.current.width = width;
        })
      }
    >
      {editable && (
        <AppText variant="caption" tone="muted">
          Drag the handle to reorder slides · اسحبي المقبض لتغيير ترتيب الشرائح
        </AppText>
      )}
      <ScrollView
        ref={scroll}
        horizontal
        scrollEnabled={!drag}
        scrollEventThrottle={16}
        onScroll={(e) => {
          layout.current.offset = e.nativeEvent.contentOffset.x;
        }}
        contentContainerStyle={{ gap: 10 }}
      >
        {slides.map((s, i) => (
          <SlideReorderItem
            key={s.id}
            index={i}
            title={s.title}
            editable={editable}
            selected={selected === i}
            target={drag?.to === i}
            dragging={drag?.from === i}
            onSelect={() => onSelect(i)}
            onBegin={(x: number) => {
              if (!latest.current.editable) return;
              active.current = { from: i, to: i, x };
              preview(x);
            }}
            onMove={preview}
            onFinish={finish}
            onStep={(delta: number) => {
              const to = i + delta;
              if (to >= 0 && to < slides.length) onMove(i, to);
            }}
          >
            {renderSlide(i)}
          </SlideReorderItem>
        ))}
      </ScrollView>
      {drag && (
        <AppText accessibilityLiveRegion="polite">
          Slide {drag.from + 1} → {drag.to + 1}
        </AppText>
      )}
    </View>
  );
}
function SlideReorderItem({
  index,
  title,
  editable,
  selected,
  target,
  dragging,
  onSelect,
  onBegin,
  onMove,
  onFinish,
  onStep,
  children,
}: any) {
  const handlers = useRef({ onBegin, onMove, onFinish });
  useLayoutEffect(() => {
    handlers.current = { onBegin, onMove, onFinish };
  }, [onBegin, onMove, onFinish]);
  // PanResponder stores these callbacks; ref reads occur only during gesture events.
  // eslint-disable-next-line react-hooks/refs
  const [pan] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => handlers.current.onBegin(e.nativeEvent.pageX),
      onPanResponderMove: (_e, g) => handlers.current.onMove(g.moveX),
      onPanResponderRelease: () => handlers.current.onFinish(true),
      onPanResponderTerminate: () => handlers.current.onFinish(false),
      onPanResponderTerminationRequest: () => false,
    }),
  );
  return (
    <View
      style={{
        width: 155,
        padding: 5,
        borderWidth: 2,
        borderColor: target ? "#526443" : selected ? "#839a6e" : "transparent",
        borderRadius: 9,
        opacity: dragging ? 0.6 : 1,
      }}
    >
      <TouchTarget accessibilityLabel={`Select slide ${index + 1}`} onPress={onSelect}>
        {children}
        <AppText variant="caption">
          {index + 1}. {title.slice(0, 22)}
        </AppText>
      </TouchTarget>
      {editable && (
        <View
          {...pan.panHandlers}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={`Move slide ${index + 1}`}
          accessibilityHint="Drag left or right to reorder"
          accessibilityActions={[
            { name: "increment", label: "Move later" },
            { name: "decrement", label: "Move earlier" },
          ]}
          onAccessibilityAction={(e) => onStep(e.nativeEvent.actionName === "increment" ? 1 : -1)}
          style={{ alignItems: "center", padding: 8, touchAction: "none" } as any}
        >
          <GripVertical size={20} color="#526443" />
        </View>
      )}
    </View>
  );
}
