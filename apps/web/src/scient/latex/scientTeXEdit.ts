import type { Node } from "@tiptap/pm/model";
import type { LatexEditTracker } from "./scientTeX/latexEditTracker";
import { latexPendingPositions } from "./latexPendingMarks";
import { latexOwnedSourcePatch } from "./latexSourceEditPlan";
import type { LatexVisualDocument } from "./latexVisualDocument";
import { documentTree } from "./scientTeXDocument";
import type { Entry } from "./scientTeXIdentity";
import { blockAt } from "./scientTeXTree";

// A step may touch several blocks or changes may have accumulated since the
// last publication. Only take the shortcut for one immutable sibling change.
export function changedBlock(tracker: LatexEditTracker, previous: LatexVisualDocument) {
  const { base, doc } = tracker;
  if (
    !base ||
    !tracker.closedReplacements ||
    base.childCount !== doc.childCount ||
    !base.sameMarkup(doc) ||
    latexPendingPositions(base).size ||
    latexPendingPositions(doc).size ||
    tracker.fields.length
  )
    return null;
  const firstChange = tracker.changed[0];
  if (!firstChange) return null;
  const tree = documentTree(previous, base);
  if (!tree) return null;
  const at = tracker.mapping.invert().map(firstChange[0], -1);
  const hit = blockAt(tree, at);
  if (!hit) return null;
  const { position, offset, block } = hit;
  const before = base.child(position);
  // Each map is in its own intermediate coordinates. The block start stays
  // fixed, but its end can move with every step in a typing burst.
  let size = before.nodeSize;
  let valid = true;
  for (const map of tracker.mapping.maps) {
    map.forEach((from, to, start, end) => {
      const last = offset + size;
      const interior = from > offset && to < last;
      const atom = size === 1 && from === offset && to === last && end - start === 1;
      if (start !== from || (!interior && !atom)) valid = false;
      size += end - to;
    });
    if (!valid) return null;
  }
  const after = doc.child(position);
  const old = previous.blocks[position];
  if (
    !old ||
    old.from !== block.from ||
    old.to !== block.to ||
    old.node !== block.node ||
    before === after ||
    after.nodeSize !== size ||
    doc.content.size - base.content.size !== size - before.nodeSize
  )
    return null;
  return { position, offset, before, after, doc, tree };
}

export type Change = NonNullable<ReturnType<typeof changedBlock>>;

// Use the actual step addresses for repeated text. Minimizing the whole
// paragraph would slide an insertion past a run of identical characters.
function prosePatch(change: Change, tracker: LatexEditTracker, source: string) {
  const { before, after, offset } = change;
  if (
    !before.sameMarkup(after) ||
    before.firstChild?.text !== source ||
    before.firstChild.marks.length ||
    after.firstChild?.marks.length ||
    !after.firstChild?.text ||
    !tracker.changed.length
  )
    return null;
  const text = after.firstChild.text;
  let left = Infinity;
  let right = -Infinity;
  for (const [from, to] of tracker.changed) {
    left = Math.min(left, from);
    right = Math.max(right, to);
  }
  const inverse = tracker.mapping.invert();
  const start = inverse.map(left, -1) - offset - 1;
  const end = inverse.map(right, 1) - offset - 1;
  if (
    start < 0 ||
    end < start ||
    end > source.length ||
    left !== offset + 1 + start ||
    right > offset + 1 + text.length ||
    text.trim() !== text ||
    !/^[a-zA-Z0-9 .,!?'"():+-]+$/u.test(source)
  )
    return null;
  const replacement = text.slice(start, right - offset - 1);
  if (source.slice(0, start) + replacement + source.slice(end) !== text) return null;
  return latexOwnedSourcePatch(source, start, end, replacement);
}

function changedFormula(before: Node, after: Node) {
  if (before.type.name === "latexDisplayMath") return { before, after, occurrence: 0 };
  if (before.type.name !== "paragraph" || !before.sameMarkup(after)) return null;
  let occurrence = 0;
  let result = null;
  for (let i = 0; i < before.childCount; i++) {
    const old = before.child(i);
    const next = after.child(i);
    if (old !== next) {
      if (result || old.type.name !== "latexInlineMath") return null;
      result = { before: old, after: next, occurrence };
    }
    if (old.type.name === "latexInlineMath") occurrence++;
  }
  return result;
}

export function fieldPatch(entry: Entry, change: Change, tracker: LatexEditTracker) {
  const { before, after } = change;
  if (before.type !== after.type || before.childCount !== after.childCount) return null;
  if (before.type.name === "paragraph" && before.childCount === 1 && before.firstChild?.isText)
    return prosePatch(change, tracker, entry.block.source);
  const formula = changedFormula(before, after);
  if (!formula) return null;
  const { tex } = formula.after.attrs;
  const old = formula.before;
  if (
    typeof tex !== "string" ||
    old.attrs.lockedSource ||
    !old.type.create({ ...old.attrs, tex }, old.content, old.marks).eq(formula.after)
  )
    return null;
  const role = old.type.name === "latexDisplayMath" ? "display" : "inline";
  const part = entry.parts.filter((item) => item.role === role)[formula.occurrence];
  const source = entry.block.source;
  if (!part || source.slice(part.from, part.to) !== old.attrs.tex) return null;
  const patch = latexOwnedSourcePatch(source, part.from, part.to, tex);
  return patch && patch.expected !== undefined && /^\d*$/u.test(patch.expected + patch.replacement)
    ? patch
    : null;
}
