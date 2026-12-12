import { ScrollView, View } from "react-native";
import Svg, { Circle, Path, Rect, Text as SvgText } from "react-native-svg";
import { AppText } from "@/components";
import { kit } from "@/components/MobileKit";
import { describeDiagram, layoutDiagram } from "../../../../shared/learning-hub/diagram-layout";
import { evidenceLabel, lessonBlockLabels } from "../../../../shared/learning-hub/lesson-view";
import type { LessonDiagram } from "../../../../shared/contracts/learning-hub";

/** Mobile rendering of a stored lesson diagram: the same shared layout as web, drawn with react-native-svg. */
export function LessonDiagramNative({ diagram, ar }: { diagram: LessonDiagram; ar: boolean }) {
  const layout = layoutDiagram(diagram);
  const connections = describeDiagram(diagram);
  return (
    <View style={kit.badge} accessibilityLabel={`${diagram.title}. ${connections.join("; ")}`}>
      <AppText weight="semibold">{diagram.title}</AppText>
      <AppText tone={diagram.evidence === "verified" ? "primary" : "muted"} testID={`evidence-${diagram.evidence}`}>
        {evidenceLabel(diagram.kind, diagram.evidence, ar)}
      </AppText>
      <ScrollView horizontal style={{ direction: "ltr", backgroundColor: "#ffffff", borderRadius: 12 }}>
        <Svg width={layout.width} height={layout.height} viewBox={`0 0 ${layout.width} ${layout.height}`}>
          {layout.items.map((p, i) => {
            if (p.t === "rect")
              return (
                <Rect
                  key={i}
                  x={p.x}
                  y={p.y}
                  width={p.w}
                  height={p.h}
                  rx={p.rx}
                  fill={p.fill}
                  stroke={p.stroke}
                  {...(p.dash ? { strokeDasharray: p.dash } : {})}
                />
              );
            if (p.t === "path")
              return (
                <Path
                  key={i}
                  d={p.d}
                  stroke={p.stroke}
                  strokeWidth={p.width}
                  fill={p.fill ?? "none"}
                  strokeLinejoin="round"
                  {...(p.dash ? { strokeDasharray: p.dash } : {})}
                />
              );
            if (p.t === "circle") return <Circle key={i} cx={p.cx} cy={p.cy} r={p.r} fill={p.fill} stroke={p.stroke} />;
            if (p.t === "arrow")
              return (
                <Path
                  key={i}
                  d="M0 0 L-9 -4.5 L-9 4.5 Z"
                  fill={p.fill}
                  transform={`translate(${p.x} ${p.y}) rotate(${(p.angle * 180) / Math.PI})`}
                />
              );
            return (
              <SvgText key={i} x={p.x} y={p.y} fontSize={p.size} textAnchor={p.anchor} fill={p.fill} fontWeight={p.bold ? "600" : "400"}>
                {p.text}
              </SvgText>
            );
          })}
        </Svg>
      </ScrollView>
      {!!diagram.caption && <AppText tone="muted">{diagram.caption}</AppText>}
      {connections.length > 0 && (
        <View>
          <AppText tone="muted">{lessonBlockLabels.connections[ar ? 1 : 0]}</AppText>
          {connections.map((c, i) => (
            <AppText key={i} tone="muted">
              • {c}
            </AppText>
          ))}
        </View>
      )}
    </View>
  );
}
