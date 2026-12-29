import type { Mappable } from "@tiptap/pm/transform";
import type { PagedUnit } from "./latexPagedFlow";
import type { PassiveBoundary } from "./latexPassivePagination";

export interface Part {
  readonly unit: PagedUnit;
  readonly from: number;
  readonly to: number;
  readonly naturalTop: number;
  readonly row?: number | undefined;
  readonly passive?: PassiveBoundary | undefined;
  /** The line starts after a hyphenation break inside a word. */
  readonly hyphenated?: boolean | undefined;
}
export interface Measurement {
  readonly parts: readonly Part[];
  readonly height: number;
  readonly marginTop: number;
  readonly marginBottom: number;
  readonly wordSpacing?: number;
  readonly lastLineEnd?: number;
  readonly displayIndent?: number;
  readonly nestedDisplays?: readonly { from: number; to: number }[];
}

// ProseMirror already mapped the published lines. Reuse the page plan only
// when every measured break still agrees, including the last line's end.
export function retainParagraphLines(
  before: Measurement,
  next: Measurement,
  position: number,
  mapping: Mappable,
): Measurement | null {
  if (
    before.height !== next.height ||
    before.marginTop !== next.marginTop ||
    before.marginBottom !== next.marginBottom ||
    before.wordSpacing !== next.wordSpacing ||
    before.parts.length !== next.parts.length ||
    !next.parts.length ||
    before.nestedDisplays ||
    next.nestedDisplays
  )
    return null;
  const parts: Part[] = [];
  for (const [i, line] of next.parts.entries()) {
    const old = before.parts[i]!;
    if (
      old.passive ||
      line.passive ||
      old.hyphenated !== line.hyphenated ||
      old.naturalTop !== line.naturalTop ||
      mapping.map(position + old.from) !== position + line.from ||
      mapping.map(position + old.to) !== position + line.to ||
      Object.keys(old.unit).length !== Object.keys(line.unit).length ||
      Object.entries(line.unit).some(
        ([key, value]) => key !== "key" && old.unit[key as keyof PagedUnit] !== value,
      )
    )
      return null;
    parts.push({ ...line, unit: old.unit });
  }
  return { ...next, parts };
}
