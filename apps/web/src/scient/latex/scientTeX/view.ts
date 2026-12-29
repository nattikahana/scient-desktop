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
