import {
  applyDocumentSourcePatches,
  validateDocumentSourcePatches,
} from "@scientfactory/scient-document";
import type { LatexSourceEdit } from "./latexSourceEditPlan";
import {
  latexSourceEditKeepsLocks,
  projectLatexVisualDocument,
  type LatexVisualDocument,
} from "./latexVisualDocument";
import { Entry } from "./scientTeXIdentity";
import type { LivePart } from "./scientTeXParts";

const maxLength = 8192;

// Only accept self-contained prose and literal fractions. A partial read
// cannot infer macro definitions or repair a change in block structure.
export function fragmentCandidate(source: string) {
  if (!source || source.length > maxLength || source.trim() !== source) return false;
  let literal = source.replace(/\\[[\]()]/gu, "");
  // Reduce complete numeric subexpressions from the inside out. Never
  // consume an unknown command or unbalanced argument as a fraction.
  for (let depth = 0; depth < 32 && literal.includes("\\"); depth++) {
    const next = literal.replace(/\\[dt]?frac\{\d+\}\{\d+\}/gu, "0");
    if (next === literal) return false;
    literal = next;
  }
  return !/[\\{}%#&\r\n]/u.test(literal);
}

export function readFragment(
  source: string,
  from: number,
  id: string,
  prepared?: LatexVisualDocument,
) {
  if (!fragmentCandidate(source)) return null;
  const doc = prepared ?? projectLatexVisualDocument(source);
  const [block] = doc.blocks;
  if (
    doc.source !== source ||
    doc.generated ||
    doc.blocks.length !== 1 ||
    !block?.editable ||
    block.source !== source ||
    block.node.attrs?.lockedSource ||
    (block.node.type !== "paragraph" && block.node.type !== "latexDisplayMath")
  )
    return null;
  const entry = new Entry({ ...block, from, to: from + source.length }, id);
  return { doc, entry };
}

export function sameFields(left: readonly LivePart[], right: readonly LivePart[]) {
  return (
    left.length === right.length &&
    left.every((part, i) => {
      const other = right[i]!;
      return (
        part.role === other.role &&
        part.access === other.access &&
        part.from === other.from &&
        part.to === other.to
      );
    })
  );
}

export function literalPatch(edit: LatexSourceEdit) {
  const [p] = edit.patches;
  if (
    edit.physical ||
    edit.root ||
    edit.patches.length !== 1 ||
    !p ||
    p.expected === undefined ||
    p.expected === p.replacement ||
    p.replacement.length > maxLength ||
    /[^a-zA-Z0-9 ]/u.test(p.expected + p.replacement)
  )
    return null;
  try {
    validateDocumentSourcePatches(edit.source, edit.patches);
    return p;
  } catch {
    return null;
  }
}

export function reviseFragment(
  local: NonNullable<ReturnType<typeof readFragment>>,
  edit: LatexSourceEdit,
  fieldId: string,
  prepared?: LatexVisualDocument,
) {
  const { doc, entry } = local;
  const slot = entry.objects.findIndex((o) => o.id === fieldId);
  const target = entry.objects[slot]?.part;
  if (!target || !latexSourceEditKeepsLocks(doc, edit)) return null;
  const next = applyDocumentSourcePatches(edit.source, edit.patches);
  const parsed = readFragment(next, entry.block.from, entry.id, prepared);
  if (!parsed || parsed.entry.block.node.type !== entry.block.node.type) return null;

  // The intended field may resize. Its ancestors and later siblings must
  // follow it exactly, even if two formulas have identical spelling.
  const delta = next.length - edit.source.length;
  const expected = entry.parts.map((part) => {
    if (part.from >= target.to) return { ...part, from: part.from + delta, to: part.to + delta };
    if (part.from <= target.from && part.to >= target.to) return { ...part, to: part.to + delta };
    return part;
  });
  return sameFields(expected, parsed.entry.parts) ? parsed : null;
}
