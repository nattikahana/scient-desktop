import {
  closingBrace,
  displayMathBodyRange,
  latexVisualInlineSourceMapper,
  type LatexVisualSourceBlock,
} from "./latexVisualDocument";
import { scientificParts, type ScientificPart } from "./latexScientificParts";

type Role =
  | ScientificPart["role"]
  | "text"
  | "paragraph"
  | "inline"
  | "display"
  | "fraction"
  | "numerator"
  | "denominator";
export interface LivePart {
  readonly role: Role;
  // Relative UTF-16 offsets never change just because an earlier block grows.
  readonly from: number;
  readonly to: number;
  readonly access: "container" | "field" | "text" | "source";
}

function addFractions(parts: LivePart[], source: string, from: number, to: number, depth = 0) {
  if (depth > 32) return;
  for (let i = from; i < to; i++) {
    if (source[i] === "%") {
      const end = source.indexOf("\n", i);
      if (end < 0) return;
      i = end;
      continue;
    }
    if (source[i] !== "\\") continue;
    const command = /^\\(?:d|t)?frac[ \t]*\{/u.exec(source.slice(i, i + 64));
    if (!command) {
      i++;
      continue;
    }
    const start = i + command[0].length;
    const middle = closingBrace(source, start - 1);
    if (middle === null || middle >= to) return;
    let brace = middle + 1;
    while (brace < to && (source[brace] === " " || source[brace] === "\t")) brace++;
    if (source[brace] !== "{") continue;
    const end = closingBrace(source, brace);
    if (end === null || end >= to) return;
    parts.push({ role: "fraction", from: i, to: end + 1, access: "container" });
    for (const [role, left, right] of [
      ["numerator", start, middle],
      ["denominator", brace + 1, end],
    ] as const) {
      parts.push({ role, from: left, to: right, access: "field" });
      addFractions(parts, source, left, right, depth + 1);
    }
    i = end;
  }
}

function addMath(
  parts: LivePart[],
  source: string,
  role: "inline" | "display",
  from: number,
  to: number,
  tex: unknown,
) {
  if (source.slice(from, to) !== tex) return;
  parts.push({ role, from, to, access: "field" });
  addFractions(parts, source, from, to);
}

function addParagraph(parts: LivePart[], block: LatexVisualSourceBlock) {
  const node = block.sourceNode ?? block.node;
  const source = block.source;
  const plain =
    node.content?.every((n) => n.type === "text" && !n.marks?.length) &&
    node.content.map((n) => n.text).join("") === source;
  const span = { from: 0, to: source.length };
  parts.push({ role: "paragraph", ...span, access: plain ? "text" : "container" });
  if (plain) {
    if (source) parts.push({ role: "text", ...span, access: "text" });
    return;
  }
  const rangeOf = latexVisualInlineSourceMapper({ ...block, node });
  if (!rangeOf) return;
  let offset = 0;
  for (const item of node.content ?? []) {
    const end = offset + (item.type === "text" ? (item.text?.length ?? 0) : 1);
    const math = item.type === "latexInlineMath" && !item.attrs?.lockedSource;
    const text = item.type === "text" && item.text && !item.marks?.length;
    const range = (math || text) && rangeOf(offset, end);
    offset = end;
    if (!range) continue;
    const from = range.from - block.from;
    const to = range.to - block.from;
    if (math) {
      const width = item.attrs?.wrapper === "paren" ? 2 : 1;
      addMath(parts, source, "inline", from + width, to - width, item.attrs?.tex);
    } else if (source.slice(from, to) === item.text) {
      parts.push({ role: "text", from, to, access: "text" });
    }
  }
}

export function partsOf(block: LatexVisualSourceBlock): readonly LivePart[] {
  const { source, editable } = block;
  const canContain =
    editable && !block.node.attrs?.lockedSource && block.node.type !== "latexRawBlock";
  const parts = scientificParts(source).map<LivePart>((part) => ({
    ...part,
    access:
      canContain && part.role !== "caption" && part.role !== "drawing" && part.role !== "verbatim"
        ? "container"
        : "source",
  }));
  const node = block.sourceNode ?? block.node;
  if (!editable || node.attrs?.lockedSource) return parts;
  if (node.type === "latexDisplayMath") {
    const range = displayMathBodyRange(source);
    if (range) addMath(parts, source, "display", range.from, range.to, node.attrs?.tex);
  } else if (node.type === "paragraph") {
    addParagraph(parts, block);
  }
  return parts;
}
