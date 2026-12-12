import { useId } from "react";
import { describeDiagram, layoutDiagram } from "../../../../shared/learning-hub/diagram-layout";
import { evidenceLabel, lessonBlockLabels } from "../../../../shared/learning-hub/lesson-view";
import type { LessonDiagram } from "../../../../shared/contracts/learning-hub";

/** Renders a stored, validated lesson diagram as inline SVG (same layout as mobile). */
export function LessonDiagramView({ diagram, ar }: { diagram: LessonDiagram; ar: boolean }) {
  const layout = layoutDiagram(diagram);
  const titleId = useId();
  const connections = describeDiagram(diagram);
  const verified = diagram.evidence === "verified";
  return (
    <figure className="glass-inset space-y-2 rounded-2xl p-3" aria-labelledby={titleId}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong id={titleId} className="text-sm" dir="auto">
          {diagram.title}
        </strong>
        <span
          className={`rounded-full px-2 text-xs ${verified ? "bg-[#526443] text-white" : "border text-muted-foreground"}`}
          data-evidence={diagram.evidence}
        >
          {evidenceLabel(diagram.kind, diagram.evidence, ar)}
        </span>
      </div>
      <div className="overflow-x-auto rounded-xl border bg-white" dir="ltr">
        <svg
          role="img"
          aria-label={`${diagram.title}. ${connections.join("; ")}`}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          width={layout.width}
          style={{ maxWidth: "100%", height: "auto", display: "block" }}
        >
          {layout.items.map((p, i) => {
            if (p.t === "rect")
              return (
                <rect
                  key={i}
                  x={p.x}
                  y={p.y}
                  width={p.w}
                  height={p.h}
                  rx={p.rx}
                  fill={p.fill}
                  stroke={p.stroke}
                  strokeDasharray={p.dash}
                />
              );
            if (p.t === "path")
              return (
                <path
                  key={i}
                  d={p.d}
                  stroke={p.stroke}
                  strokeWidth={p.width}
                  strokeDasharray={p.dash}
                  fill={p.fill ?? "none"}
                  strokeLinejoin="round"
                />
              );
            if (p.t === "circle")
              return <circle key={i} cx={p.cx} cy={p.cy} r={p.r} fill={p.fill} stroke={p.stroke} />;
            if (p.t === "arrow")
              return (
                <path
                  key={i}
                  d="M0 0 L-9 -4.5 L-9 4.5 Z"
                  fill={p.fill}
                  transform={`translate(${p.x} ${p.y}) rotate(${(p.angle * 180) / Math.PI})`}
                />
              );
            return (
              <text
                key={i}
                x={p.x}
                y={p.y}
                fontSize={p.size}
                textAnchor={p.anchor}
                fill={p.fill}
                fontWeight={p.bold ? 600 : 400}
              >
                {p.text}
              </text>
            );
          })}
        </svg>
      </div>
      {diagram.caption && (
        <figcaption className="text-xs text-muted-foreground" dir="auto">
          {diagram.caption}
        </figcaption>
      )}
      {connections.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted-foreground">
            {lessonBlockLabels.connections[ar ? 1 : 0]}
          </summary>
          <ul className="list-disc ps-5" dir="auto">
            {connections.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
        </details>
      )}
    </figure>
  );
}
