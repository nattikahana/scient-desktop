import type { CSSProperties, Ref } from "react";

/** The first Visual document is a window onto one editable paragraph.
 * Offsets count UTF-16 units in the displayed field. IDs are opaque. */
interface TextTarget {
  readonly revision: string;
  readonly objectId: string;
  readonly occurrenceId: string;
  readonly field: "text";
}

export interface ParagraphView extends TextTarget {
  readonly kind: "paragraph";
  readonly text: string;
  readonly actions: readonly ["replaceText"];
}

export interface ReplaceText extends TextTarget {
  readonly kind: "replaceText";
  readonly from: number;
  readonly to: number;
  readonly text: string;
  readonly composing: boolean;
}

/** A new view acknowledges a draft. Only the session can confirm a write. */
export interface ParagraphPort {
  open(position: number): ParagraphView | null;
  replace(edit: ReplaceText): ParagraphView | null;
  close(): boolean;
}

export interface ChangedObject {
  readonly objectId: string;
  readonly occurrenceId: string;
}

/** A successful document write. Rebuild the view if a local target is unknown. */
export interface DocumentChange {
  readonly revision: string;
  readonly changed: readonly ChangedObject[] | "all";
}

/** The identifier follows one mounted occurrence across layout and local edits. */
export interface FormulaReading {
  readonly id: string;
  readonly display: boolean;
  readonly locked: boolean;
  readonly empty: boolean;
}

export interface FormulaView extends FormulaReading {
  readonly numbered: boolean;
  readonly referenceLabel: string | null;
  readonly actions: {
    readonly toggleNumbering: boolean;
    readonly editLabel: boolean;
    readonly changeStructure: boolean;
    readonly changePlacement: boolean;
  };
}

export type LatexTableAction =
  | { kind: "background" | "foreground"; scope: "cell" | "row" | "column" | "table"; color: string }
  | { kind: "stripes"; first: string; second: string; startRow: number }
  | { kind: "rule-color"; color: string }
  | {
      kind: "column";
      alignment: "left" | "center" | "right";
      width: string;
      wrapping: "natural" | "fixed" | "flexible";
    }
  | { kind: "rule"; edge: "above" | "below"; enabled: boolean }
  | { kind: "merge" | "split" }
  | { kind: "caption-position"; position: "above" | "below" }
  | { kind: "placement"; value: string }
  | { kind: "multipage" }
  | {
      kind: "row" | "column-structure";
      operation: "insert-before" | "insert-after" | "delete" | "previous" | "next";
    }
  | { kind: "repeat-header"; rows: number }
  | { kind: "continuation"; text: string };

/** Field identifiers are scoped to the mounted table. Only span owners draw cells. */
export interface TableCellView {
  readonly id: string;
  readonly column: number;
  readonly rowSpan: number;
  readonly colSpan: number;
  readonly locked: boolean;
  readonly alignment: string;
  readonly justified: boolean;
  readonly style: Readonly<Record<string, string | number | undefined>>;
}

export interface TableRowView {
  readonly id: string;
  readonly size?: string | undefined;
  readonly cells: readonly TableCellView[];
}
export interface TableBandView {
  readonly rows: readonly TableRowView[];
  readonly rule: boolean;
}
export interface TableView {
  readonly rows: readonly TableRowView[];
  readonly columns: readonly { readonly id: string; readonly width: string | undefined }[];
  readonly header: boolean;
  readonly kind: string;
  readonly style: string;
  readonly floating: boolean;
  readonly mixed: boolean;
  readonly trimLeft: boolean;
  readonly trimRight: boolean;
  readonly dimensions: Readonly<Record<string, string | number | undefined>>;
  readonly caption: {
    readonly id: string;
    readonly below: boolean;
    readonly present: boolean;
    readonly editable: boolean;
    readonly number: string | null;
  };
  readonly notes: readonly { readonly label: string | null; readonly text: string }[];
  readonly bands: {
    readonly head: TableBandView;
    readonly foot: TableBandView;
    readonly lastFoot: TableBandView;
  } | null;
}

export interface TableOptions {
  readonly alignment: "left" | "center" | "right";
  readonly width: string;
  readonly wrapping: "natural" | "fixed" | "flexible";
  readonly flexible: boolean;
  readonly multipage: boolean;
  readonly canPaginate: boolean;
  readonly canRestructure: boolean;
  readonly placement: string | null;
}

export interface Artwork {
  frame: boolean;
  width: string | null;
  height: string | null;
  vertical: "center" | "bottom";
  angle: number;
}

export interface GraphicLayout {
  readonly width: string | undefined;
  readonly height: string | undefined;
  readonly trim: readonly number[] | null | undefined;
  readonly clip: boolean | undefined;
  readonly keepAspectRatio: boolean | undefined;
}

export type ProseRun =
  | { kind: "break" }
  | { kind: "text"; text: string }
  | { kind: "formula"; id: string }
  | {
      kind: "reference";
      id: string;
      label: string;
      text: string;
      accessibleName: string;
      disabled: boolean;
    }
  | {
      kind: "group";
      children: readonly ProseRun[];
      tag?: "strong" | "em" | "u" | "code";
      style?: string | undefined;
      direction?: { name: string; dir: string; lang: string | null } | undefined;
      color?: string | undefined;
      fontSize?: string | undefined;
      fontWeight?: string | undefined;
      fontStyle?: string | undefined;
    };

export interface FieldPiece {
  readonly text: string;
  readonly editable: boolean;
  readonly edit?:
    | { readonly base: string; readonly same: readonly (readonly [number, number, number])[] }
    | undefined;
}

export interface TitleField {
  readonly name: string;
  readonly index: number;
  readonly protected?: boolean;
  readonly breaks: boolean;
  readonly mark?: string | undefined;
  readonly markAfter?: boolean | undefined;
  readonly pieces: readonly FieldPiece[];
}

type ListingStyle = {
  size: string;
  color: string;
  bold: boolean | null;
  italic: boolean | null;
  family: string;
};
export interface ListingPresentation {
  basic: ListingStyle;
  keyword: ListingStyle;
  comment: ListingStyle;
  string: ListingStyle;
  number: ListingStyle;
  language: string;
  numbers: string;
  frame: string;
  captionPosition: string;
  firstNumber: number;
  step: number;
  tabSize: number;
  numberSep: string | undefined;
  breakLines: boolean;
  showStringSpaces: boolean;
  numberBlankLines: boolean;
}

export type OutlineItem = {
  id: number;
  level: number;
  label: string;
  draw?: ((element: HTMLSpanElement) => (() => void) | undefined) | undefined;
};

export interface PaperView {
  visualNotice: boolean;
  visualScroll: Ref<HTMLDivElement>;
  zoomFrame: Ref<HTMLDivElement>;
  paperStage: Ref<HTMLDivElement>;
  zoom: number;
  fit: boolean;
  inset: number;
  shownWidth: number;
  paperStyle: CSSProperties;
  direction: string;
  language: string | undefined;
  indentAfterHeading: boolean;
  documentClass: string;
  titlePage: boolean;
  onDrop: (event: DragEvent) => void;
}

export interface Reading {
  readonly runs: readonly ProseRun[];
  draw(id: string, complete: (markup: string | null) => void): () => void;
}
export type DisplayBlock = { readonly id: string } & (
  | { readonly kind: "paragraph"; readonly text: string }
  | { readonly kind: "reading"; readonly reading: Reading }
  | {
      readonly kind: "table";
      readonly table: TableView;
      readonly columns: number;
      readonly cells: ReadonlyMap<string, Reading>;
    }
  | { readonly kind: "protected" }
);
export interface FieldDocument {
  readonly blocks: readonly DisplayBlock[];
  readonly paragraphs: ParagraphPort;
  reveal(id: string): void;
}
/** Each connection lives for one host. Disconnect on removal or service replacement.
 * Native editing, history and all file operations belong to the session. */
export type SurfaceConnection = (host: HTMLDivElement | null) => (() => void) | undefined;
export type WorkspaceSurfaces = Readonly<
  Record<"tools" | "references" | "status", SurfaceConnection> & {
    document: SurfaceConnection | FieldDocument;
  }
>;

export interface ScientTeXWorkspace {
  stable: boolean;
  covered: boolean;
  loading: boolean;
  onOpen: () => void;
  retry: () => void;
  workspace: Ref<HTMLDivElement>;
  ownerId: string;
  reveal: (event: MouseEvent) => void;
  closeSearch: (() => void) | undefined;
  editing: (active: boolean) => void;
  outline: {
    file: string | undefined;
    items: readonly OutlineItem[];
    navigate: (id: number) => void;
  } | null;
  paper: PaperView;
  references: boolean;
  dock: Ref<HTMLDivElement>;
  dockVisible: boolean;
  colors: CSSProperties;
  readonly surfaces: WorkspaceSurfaces;
}

// Ink addresses are local display positions. Adjacent fields have a one-unit gap.
export type InkNode =
  | {
      kind: "run";
      style?: "bold" | "italic" | "underline" | "code";
      text: string;
      from: number;
      to: number;
      math: boolean;
    }
  | { kind: "symbol"; reference?: boolean; text: string; from: number; to: number }
  | { kind: "row"; items: InkNode[] }
  | { kind: "grid"; env: "round" | "square" | "aligned" | "plain" | "table"; rows: InkNode[][] }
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
