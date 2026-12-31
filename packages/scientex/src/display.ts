// Ink addresses are local display positions. Adjacent fields have a one-unit gap.
export type InkStyle = "bold" | "italic" | "underline" | "code" | "strike";

export type InkRowPresentation =
  | "math"
  | "display"
  | "bold"
  | "italic"
  | "underline"
  | "code"
  | "strike"
  | "sans"
  | "serif"
  | "note"
  | "vector"
  | "blackboard"
  | "calligraphic"
  | "fraktur"
  | "script"
  | "boxed"
  | "cancel"
  | "accent"
  | "overset"
  | "underset"
  | "overline"
  | "underbrace"
  | "overbrace"
  | "link"
  | "footnote"
  | "heading"
  | "paragraph"
  | "list"
  | "orderedList";

export type InkEmbeddedBlock = Omit<InkBlock, "fields" | "display" | "pageBreak">;

export type InkNode =
  | {
      kind: "run";
      upright?: boolean;
      style?: InkStyle;
      text: string;
      from: number;
      to: number;
      math: boolean;
    }
  | {
      kind: "symbol";
      prose?: boolean;
      reference?: boolean;
      chip?: boolean;
      footnote?: boolean;
      text: string;
      from: number;
      to: number;
    }
  | {
      kind: "row";
      presentation?: InkRowPresentation;
      color?: string;
      scale?: number;
      level?: number;
      accent?: string;
      annotation?: InkNode;
      items: InkNode[];
    }
  | {
      kind: "grid";
      env:
        | "round"
        | "square"
        | "brace"
        | "bar"
        | "doubleBar"
        | "aligned"
        | "array"
        | "plain"
        | "table"
        | "cases";
      gaps?: number[];
      rows: InkNode[][];
    }
  | { kind: "frac"; top: InkNode; bottom: InkNode; binom?: boolean }
  | { kind: "root"; body: InkNode; index?: InkNode }
  | { kind: "script"; base: InkNode; sup?: InkNode; sub?: InkNode }
  | { kind: "block"; block: InkEmbeddedBlock };

export type InkAction =
  | "split"
  | "joinPrevious"
  | "joinNext"
  | "fraction"
  | "root"
  | "addRow"
  | "insertRowAbove"
  | "addColumn"
  | "insertColumnLeft"
  | "deleteRow"
  | "deleteColumn"
  | "deleteTable"
  | "bold"
  | "italic"
  | "underline"
  | "code"
  | "strike"
  | "clearFormatting"
  | "paragraph"
  | "heading1"
  | "heading2"
  | "heading3"
  | "heading1Unnumbered"
  | "heading2Unnumbered"
  | "heading3Unnumbered"
  | "toggleHeadingNumbered"
  | "quote"
  | "quotation"
  | "verse"
  | "flushleft"
  | "flushright"
  | "center"
  | "bulletList"
  | "orderedList"
  | "inlineMath"
  | "displayMath"
  | "aligned"
  | "cases"
  | "pageBreak"
  | "part"
  | "contents"
  | "alignLeft"
  | "alignCenter"
  | "alignRight"
  | "power"
  | "subscript"
  | "mergeRight"
  | "unmerge";

export type InkCommand =
  | { readonly kind: "insertTable"; readonly rows: number; readonly columns: number }
  | {
      readonly kind: "insertMatrix";
      readonly environment: "pmatrix" | "bmatrix" | "Bmatrix" | "vmatrix" | "Vmatrix" | "matrix";
      readonly rows: number;
      readonly columns: number;
      readonly display: boolean;
    }
  | {
      readonly kind: "insertBrackets";
      readonly left: string;
      readonly right: string;
      readonly size: string;
    }
  | {
      readonly kind: "insertBlock";
      readonly block:
        | "code"
        | "verbatim"
        | "abstract"
        | "theorem"
        | "lemma"
        | "proposition"
        | "corollary"
        | "claim"
        | "definition"
        | "example"
        | "remark"
        | "proof"
        | "quote"
        | "quotation"
        | "verse"
        | "flushleft"
        | "flushright"
        | "pageBreak"
        | "part"
        | "contents";
    }
  | { readonly kind: "insertMath"; readonly notation: string; readonly display: boolean }
  | { readonly kind: "insertLink"; readonly url: string; readonly label: string }
  | { readonly kind: "insertFootnote"; readonly text: string }
  | {
      readonly kind: "insertReference";
      readonly command: "ref" | "eqref" | "pageref";
      readonly key: string;
    }
  | { readonly kind: "insertCitation"; readonly key: string }
  | {
      readonly kind: "insertFigure";
      readonly path: string;
      readonly caption: string;
      readonly width?: string;
    }
  | { readonly kind: "setFigureWidth"; readonly widthPercent: number }
  | {
      readonly kind: "setListingStyle";
      readonly framed?: boolean;
      readonly numbered?: boolean;
    }
  | { readonly kind: "deleteBlock" }
  | {
      readonly kind: "setFontSize";
      readonly scale:
        | "tiny"
        | "scriptsize"
        | "footnotesize"
        | "small"
        | "normalsize"
        | "large"
        | "Large"
        | "LARGE"
        | "huge"
        | "Huge";
    }
  | { readonly kind: "setFontFamily"; readonly family: "serif" | "sans" | "mono" }
  | {
      readonly kind: "insertBibliography";
      readonly mode: "bib" | "manual" | "biblatex";
      readonly style?: string;
      readonly fileKey?: string;
      readonly styled?: boolean;
    };

export interface InkCell {
  readonly column: number;
  readonly colSpan: number;
  readonly rowSpan: number;
  readonly alignment: "left" | "center" | "right";
  readonly locked: boolean;
}
export interface InkFigurePanel {
  readonly id: string;
  readonly width?: string;
  readonly caption?: InkNode;
  readonly label?: string;
}
export interface InkDescriptionItem {
  readonly term: InkNode;
  readonly body: InkNode;
}
export interface InkExamItem {
  readonly marker?: string;
  readonly title?: InkNode;
  readonly points?: string;
  readonly correct?: boolean;
  readonly content: readonly InkNode[];
}
export interface InkAlgorithmLine {
  readonly indent: number;
  readonly number?: string;
  readonly prefix?: string;
  readonly suffix?: string;
  readonly body: InkNode;
  readonly comment?: InkNode;
  readonly blockComment?: boolean;
}
export interface InkColorBox {
  readonly title?: InkNode;
  readonly background: string;
  readonly lowerBackground?: string;
  readonly frameColor: string;
  readonly titleColor: string;
  readonly borderColor?: string;
  readonly borderWidth: string;
  readonly borderSide: "all" | "west";
  readonly borderStyle: "solid" | "dashed";
  readonly padding: string;
  readonly radius: string;
  readonly boldTitle?: boolean;
  readonly shadow?: boolean;
  readonly frameHidden?: boolean;
  readonly alignment?: "left" | "center" | "right";
  readonly upper: readonly InkNode[];
  readonly lower?: readonly InkNode[];
}
export interface InkSlideBlock {
  readonly variant: string;
  readonly title?: InkNode;
  readonly items: readonly InkNode[];
}
export interface InkSlide {
  readonly number?: number;
  readonly aspect?: string;
  readonly align?: "t" | "c" | "b";
  readonly plain?: boolean;
  readonly poster?: boolean;
  readonly title?: InkNode;
  readonly subtitle?: InkNode;
  readonly items: readonly InkNode[];
}
export interface InkBlock {
  readonly listing?: { first?: number; step: number; tabSize: number; framed: boolean };
  readonly spacing?: number;
  readonly statement?: { label: string; italic: boolean; end: boolean; environment?: string };
  readonly title?: readonly string[];
  readonly heading?: { level: number; number: string; numbered?: boolean };
  readonly list?: "ordered" | "bullet";
  readonly description?: {
    readonly items: readonly InkDescriptionItem[];
    readonly style?: "standard" | "nextline";
    readonly leftMargin?: string;
  };
  readonly examList?: {
    readonly style: string | null;
    readonly prefix: string;
    readonly suffix: string;
    readonly inline?: boolean;
    readonly symbol?: string;
    readonly answers?: boolean;
    readonly items: readonly InkExamItem[];
  };
  readonly algorithm?: {
    readonly heading?: string;
    readonly caption?: InkNode;
    readonly floating: boolean;
    readonly lines: readonly InkAlgorithmLine[];
  };
  readonly colorBox?: InkColorBox;
  readonly slide?: InkSlide;
  readonly slideBlock?: InkSlideBlock;
  readonly framedBox?: {
    readonly borderColor?: string;
    readonly background?: string;
    readonly caption?: InkNode;
    readonly items: readonly InkNode[];
  };
  readonly rich?: boolean;
  readonly placeholder?: string;
  readonly figure?: boolean;
  readonly figureWidth?: number;
  readonly figureLayout?: {
    readonly panels: readonly InkFigurePanel[];
    readonly caption?: InkNode;
  };
  readonly equationNumber?: string;
  readonly alignment?: "left" | "center" | "right";
  readonly callout?: {
    readonly kind: "quote" | "quotation" | "verse" | "callout" | "note";
    readonly color?: string;
    readonly sans?: boolean;
    readonly scale?: number;
  };
  readonly columns?: {
    readonly count: number;
    readonly widths?: readonly (string | undefined)[];
    readonly parts: readonly InkNode[];
  };
  readonly protectedBlock?: { readonly label: string };
  readonly contents?: {
    readonly heading: string;
    readonly items: readonly {
      readonly level: number;
      readonly number: string;
      readonly label: string;
    }[];
  };
  readonly referenceList?: { readonly heading: string; readonly detail: string };
  readonly table?: {
    readonly cells: InkCell[][];
    readonly caption?: InkNode;
    readonly header: boolean;
    readonly rules?: readonly ("none" | "thin" | "thick")[];
    readonly borderless?: boolean;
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
    styles?: readonly InkStyle[];
  }[];
}
export interface InkPoint {
  readonly block: number;
  readonly field: number;
  readonly caret: number;
}
export interface InkClipboardPayload {
  readonly plain: string;
  readonly markup?: string;
  readonly html?: string;
}
export interface InkDocument {
  readonly page?: { width: number; height: number; size: number };
  readonly length: number;
  readonly revision: number;
  readonly canUndo?: boolean;
  readonly canRedo?: boolean;
  block(index: number): InkBlock;
  replace(revision: number, point: InkPoint, text: string): boolean;
  selection?(version: number, from: InkPoint, to: InkPoint): string | null;
  replaceSelection?(version: number, from: InkPoint, to: InkPoint, value: string): boolean;
  clipboard?(version: number, from: InkPoint, to: InkPoint): InkClipboardPayload | null;
  paste?(version: number, from: InkPoint, to: InkPoint, payload: InkClipboardPayload): boolean;
  actions?(point: InkPoint): readonly InkAction[];
  transform?(revision: number, point: InkPoint, end: number, action: InkAction): boolean;
  command?(revision: number, point: InkPoint, end: number, command: InkCommand): boolean;
  history(redo: boolean): boolean;
  subscribe(
    listener: (point: InkPoint, changedAt?: number, changedCount?: number) => void,
  ): () => void;
  reveal(block: number): void;
}
