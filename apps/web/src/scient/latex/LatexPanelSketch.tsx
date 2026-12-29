import { useId } from "react";
import type { PanelView } from "./sketchView";
export function LatexPanelSketch({ panel }: { panel: PanelView }) {
  const marker = useId();
  return (
    <div className="scient-local-sketch">
      <div data-panel-sketch="true">
        {panel.kind === "transitions" ? transitions(panel, marker) : columns(panel)}
      </div>
    </div>
  );
}
function transitions(
  { nodes, edges }: Extract<PanelView, { kind: "transitions" }>,
  marker: string,
) {
  const xs = nodes.map((n) => n.x);
  const x = (v: number) => 24 + (v - Math.min(...xs)) * 46;
  return (
    <svg
      viewBox={"0 0 " + (x(Math.max(...xs)) + 24) + " 108"}
      width="100%"
      role="img"
      aria-label={edges.map((e) => e.a.label + " → " + e.b.label + " " + e.label).join(", ")}
    >
      <defs>
        <marker id={marker} markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
          <path d="M0 0 L6 3 L0 6 Z" fill="currentColor" />
        </marker>
      </defs>
      {edges.map(({ a, b, label, sign, color }) => {
        const middle = (x(a.x) + x(b.x)) / 2;
        const y = 54 - 8 * sign;
        return (
          <g key={a.x + ":" + b.x}>
            <path
              d={[
                "M",
                x(a.x) + sign * 17,
                y,
                "Q",
                middle,
                54 - 36 * sign,
                x(b.x) - sign * 17,
                y,
              ].join(" ")}
              stroke={color}
              fill="none"
              strokeWidth={1.6}
              markerEnd={"url(#" + marker + ")"}
            />
            <text x={middle} y={sign > 0 ? 22 : 98} textAnchor="middle" fill="currentColor">
              {label}
            </text>
          </g>
        );
      })}
      {nodes.map((n) => (
        <g key={n.x} transform={"translate(" + x(n.x) + " 54)"}>
          <circle r={18} fill="none" stroke="currentColor" strokeWidth={1.5} />
          <text y={6} textAnchor="middle" fill="currentColor">
            {n.label}
          </text>
        </g>
      ))}
    </svg>
  );
}

function columns({ bars, half, end, max, fill }: Extract<PanelView, { kind: "columns" }>) {
  return (
    <svg
      viewBox="0 0 220 151"
      width="100%"
      role="img"
      aria-label={bars.map((b) => b.label + " " + b.value).join(", ")}
    >
      <path d="M0 122H220" stroke="currentColor" />
      {bars.map((b) => {
        const height = (Number(b.value) * 95) / max;
        const width = (half * 440) / end;
        return (
          <g
            key={b.x}
            transform={"translate(" + (b.x * 220) / end + " 0)"}
            textAnchor="middle"
            fill="currentColor"
          >
            <rect x={-width / 2} width={width} y={122 - height} height={height} fill={fill} />
            <text y={116 - height}>{b.value}</text>
            <text y={143}>{b.label}</text>
          </g>
        );
      })}
    </svg>
  );
}
