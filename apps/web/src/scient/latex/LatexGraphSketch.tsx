import type { GraphView } from "./sketchView";
export function graphSketch({ left, top, width, height, edges, nodes }: GraphView, label: string) {
  return (
    <svg
      data-coordinate-sketch=""
      role="img"
      aria-label={label}
      viewBox={[left, top, width, height].join(" ")}
      style={{
        display: "block",
        marginInline: "auto",
        width: (width * 96) / 2.54,
        maxWidth: "100%",
        maxHeight: "24em",
        height: "auto",
      }}
    >
      {edges.map(({ id, ...edge }) =>
        "d" in edge ? <path key={id} {...edge} fill="none" /> : <line key={id} {...edge} />,
      )}
      {nodes.map((point) => (
        <g key={point.id} transform={"translate(" + point.x + " " + point.y + ")"}>
          <circle r={point.radius} fill={point.fill} stroke={point.stroke} strokeWidth={0.033} />
          <text
            fontSize={point.radius}
            textAnchor="middle"
            dominantBaseline="central"
            fontWeight="bold"
            fill={point.ink}
          >
            {point.label}
            {point.subscript && (
              <tspan dy=".3em" fontSize="70%">
                {point.subscript}
              </tspan>
            )}
          </text>
        </g>
      ))}
    </svg>
  );
}
