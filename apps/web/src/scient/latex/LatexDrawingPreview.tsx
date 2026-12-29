import { withOccurrenceKeys } from "./latexOccurrenceKeys";

type Pair = [number, number];
export function gridPicture({
  side,
  size,
  cells,
  dots,
  extent,
  label,
}: {
  side: number;
  size: number;
  cells: Pair[];
  dots: Pair[];
  extent: number;
  label: string;
}) {
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`-0.1 -0.1 ${side + 0.2} ${side + 0.2}`}
      style={{
        display: "inline-block",
        verticalAlign: "middle",
        width: extent + "em",
        height: extent + "em",
      }}
    >
      {withOccurrenceKeys(cells, (point) => point.join("/")).map(({ value: [x, y], key }) => (
        <rect key={key} x={x} y={size - y} width="1" height="1" fill="#b8bbc1" />
      ))}
      {Array.from({ length: size }, (_, i) => (
        <path
          key={i}
          stroke="currentColor"
          strokeWidth=".035"
          d={`M0 ${i + 1}h${side} M${i + 1} 0v${side}`}
        />
      ))}
      {withOccurrenceKeys(dots, (point) => point.join("/")).map(({ value: [x, y], key }) => (
        <circle key={key} cx={x} cy={side - y} r=".17" fill="currentColor" />
      ))}
    </svg>
  );
}
export type Shape = { id: number; x: number; y: number } & (
  | { kind: "line"; x2: number; y2: number }
  | { kind: "rectangle"; width: number; height: number }
  | { kind: "point"; radius: number }
  | { kind: "label"; value: string; subscript: string | undefined }
);
function draw(shape: Shape) {
  const { id: i, x, y } = shape;
  switch (shape.kind) {
    case "line":
      return <line key={i} x1={x} y1={y} x2={shape.x2} y2={shape.y2} strokeDasharray=".45 .3" />;
    case "rectangle":
      return <rect key={i} x={x} y={y} width={shape.width} height={shape.height} />;
    case "point":
      return <circle key={i} cx={x} cy={y} r={shape.radius} fill="currentColor" />;
    case "label": {
      const { value, subscript } = shape;
      return (
        <text
          key={i}
          x={x}
          y={y}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize="1.35"
          stroke="none"
          fill="currentColor"
        >
          {value}
          {subscript && (
            <tspan dy="0.35em" fontSize="70%">
              {subscript}
            </tspan>
          )}
        </text>
      );
    }
  }
}
export function coordinatePicture({
  label,
  shapes,
  left,
  top,
  width,
  height,
}: {
  label: string;
  shapes: Shape[];
  left: number;
  top: number;
  width: number;
  height: number;
}) {
  return (
    <svg
      data-coordinate-sketch=""
      role="img"
      aria-label={label}
      fill="none"
      stroke="currentColor"
      strokeWidth=".09"
      viewBox={[left, top, width, height].join(" ")}
      style={{
        display: "inline-block",
        width: width * 9,
        maxWidth: "100%",
        height: "auto",
        verticalAlign: "middle",
      }}
    >
      {shapes.map(draw)}
    </svg>
  );
}
