import type { Node } from "@tiptap/pm/model";
import type { LatexEditTracker } from "./latexEditTracker";
import { latexPendingPositions } from "./latexPendingMarks";
import { latexOwnedSourcePatch } from "./latexSourceEditPlan";
import type { Entry } from "./scientTeXIdentity";

// A step may touch several blocks or changes may have accumulated since the
// last publication. Only take the shortcut for one immutable sibling change.
export function changedBlock(tracker: LatexEditTracker, count: number) {
  const { base, doc } = tracker;
  if (
    !base ||
    base.childCount !== count ||
    doc.childCount !== count ||
    !base.sameMarkup(doc) ||
    latexPendingPositions(base).size ||
    latexPendingPositions(doc).size ||
    tracker.fields.length
  )
    return null;
  let position = -1;
  let offset = 0;
  for (let i = 0; i < count; i++) {
    const old = base.child(i);
    if (old !== doc.child(i)) {
      if (position !== -1) return null;
      position = i;
    } else if (position === -1) offset += old.nodeSize;
  }
  if (position === -1) return null;
  return { position, offset, before: base.child(position), after: doc.child(position) };
}

type Change = NonNullable<ReturnType<typeof changedBlock>>;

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
