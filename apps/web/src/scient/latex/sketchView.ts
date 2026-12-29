interface Vertex {
  x: number;
  label: string;
}
export type PanelView =
  | {
      kind: "transitions";
      nodes: Vertex[];
      edges: { a: Vertex; b: Vertex; color: string; label: string; sign: number }[];
    }
  | {
      kind: "columns";
      bars: { x: number; value: string; label: string }[];
      max: number;
      half: number;
      end: number;
      fill: string;
    };

export type GraphEdge = { id: number; stroke: string; strokeWidth: number } & (
  | { d: string }
  | { x1: number; y1: number; x2: number; y2: number; strokeDasharray: string | undefined }
);
export interface GraphNode {
  id: number;
  x: number;
  y: number;
  radius: number;
  fill: string;
  stroke: string;
  ink: string;
  label: string;
  subscript: string | undefined;
}
export interface GraphView {
  left: number;
  top: number;
  width: number;
  height: number;
  edges: GraphEdge[];
  nodes: GraphNode[];
}
