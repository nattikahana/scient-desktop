// Ink addresses are local display positions. Adjacent fields have a one-unit gap.
export type InkNode =
  | {
      kind: "run";
      upright?: boolean;
      style?: "bold" | "italic" | "underline" | "code";
      text: string;
      from: number;
      to: number;
      math: boolean;
    }
  | { kind: "symbol"; prose?: boolean; reference?: boolean; text: string; from: number; to: number }
  | {
      kind: "row";
      presentation?:
        | "math"
        | "display"
        | "bold"
        | "italic"
        | "underline"
        | "code"
        | "note"
        | "vector";
      items: InkNode[];
    }
  | {
      kind: "grid";
      env: "round" | "square" | "aligned" | "plain" | "table" | "cases";
      gaps?: number[];
      rows: InkNode[][];
    }
  | { kind: "frac"; top: InkNode; bottom: InkNode }
  | { kind: "root"; body: InkNode }
  | { kind: "script"; base: InkNode; sup?: InkNode; sub?: InkNode };

export type InkAction =
  | "split"
  | "joinPrevious"
  | "joinNext"
  | "fraction"
  | "root"
  | "addRow"
  | "addColumn"
  | "deleteRow"
  | "deleteColumn"
  | "bold"
  | "italic"
  | "underline"
  | "alignLeft"
  | "alignCenter"
  | "alignRight"
  | "power"
  | "subscript"
  | "mergeRight"
  | "unmerge";
export interface InkCell {
  readonly column: number;
  readonly colSpan: number;
  readonly rowSpan: number;
  readonly alignment: "left" | "center" | "right";
  readonly locked: boolean;
}
export interface InkBlock {
  readonly listing?: { first?: number; step: number; tabSize: number; framed: boolean };
  readonly spacing?: number;
  readonly statement?: { label: string; italic: boolean; end: boolean };
  readonly title?: readonly string[];
  readonly heading?: { level: number; number: string };
  readonly list?: "ordered" | "bullet";
  readonly rich?: boolean;
  readonly figure?: boolean;
  readonly table?: {
    readonly cells: InkCell[][];
    readonly caption?: InkNode;
    readonly header: boolean;
  };
  readonly paragraph?: boolean;

  readonly tree: InkNode | null;
  readonly display: boolean;
  readonly pageBreak: boolean;
  readonly fields: readonly {
    from: number;
    text: string;
    math: boolean;
    part?: "numerator" | "denominator";
    cell?: { row: number; column: number };
  }[];
}
export interface InkPoint {
  readonly block: number;
  readonly field: number;
  readonly caret: number;
}
export interface InkDocument {
  readonly page?: { width: number; height: number; size: number };
  readonly length: number;
  readonly revision: number;
  block(index: number): InkBlock;
  replace(revision: number, point: InkPoint, text: string): boolean;
  selection?(version: number, from: InkPoint, to: InkPoint): string | null;
  replaceSelection?(version: number, from: InkPoint, to: InkPoint, value: string): boolean;
  actions?(point: InkPoint): readonly InkAction[];
  transform?(revision: number, point: InkPoint, end: number, action: InkAction): boolean;
  history(redo: boolean): boolean;
  subscribe(
    listener: (point: InkPoint, changedAt?: number, changedCount?: number) => void,
  ): () => void;
  reveal(block: number): void;
}
