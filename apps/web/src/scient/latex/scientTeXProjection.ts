import type { JSONContent } from "@tiptap/core";
import type { Transaction } from "@tiptap/pm/state";
import { latexEditsAfter } from "./scientTeX/latexEditTracker";
import { latexPreambleEnd } from "./latexSourceSyntax";
import type { LatexSourceEdit } from "./latexSourceEditPlan";
import type { LatexVisualDocument, LatexVisualDocumentChange } from "./latexVisualDocument";
import { literalPatch } from "./scientTeXFragment";
import { projectTree } from "./scientTeXDocument";
import { changedBlock, type Change } from "./scientTeXEdit";
import { replaceBlock } from "./scientTeXTree";
import { visualBlockJson } from "./scientTeX/visualDocumentJson";

function plain(node: JSONContent | undefined, text: string) {
  const child = node?.content?.[0];
  return (
    node?.type === "paragraph" &&
    !node.attrs?.lockedSource &&
    node.content?.length === 1 &&
    child?.type === "text" &&
    !child.marks?.length &&
    child.text === text
  );
}

// A range has already parsed its replacement and verified the physical target.
// Reuse that reading only if Visual made exactly the same literal change.
// Anything requiring context goes through the ordinary source projector.
export function projectRangeParagraph(
  previous: LatexVisualDocument,
  edit: LatexSourceEdit,
  transaction: Transaction,
  position: number,
  fragment: LatexVisualDocument,
): LatexVisualDocumentChange | null {
  const old = previous.blocks[position];
  const parsed = fragment.blocks[0];
  const patch = literalPatch(edit);
  if (
    !old?.editable ||
    !parsed?.editable ||
    previous.generated ||
    fragment.generated ||
    fragment.blocks.length !== 1 ||
    parsed.source !== fragment.source ||
    previous.source !== edit.source ||
    !patch ||
    patch.start < old.from ||
    patch.end > old.to ||
    old.from < latexPreambleEnd(edit.source) ||
    old.source !== edit.source.slice(old.from, old.to) ||
    !/^[a-zA-Z0-9 .,!?'"():+-]+$/u.test(old.source) ||
    !plain(old.node, old.source) ||
    !plain(parsed.node, fragment.source)
  )
    return null;

  const tracker = latexEditsAfter(null, [transaction]);
  const change = tracker && changedBlock(tracker, previous);
  if (!change || change.position !== position) return null;
  const text =
    old.source.slice(0, patch.start - old.from) +
    patch.replacement +
    old.source.slice(patch.end - old.from);
  if (
    fragment.source !== text ||
    text.trim() !== text ||
    !change.before.sameMarkup(change.after) ||
    !plain(visualBlockJson(change.before), old.source)
  )
    return null;
  const node = visualBlockJson(change.after);
  if (!plain(node, text)) return null;
  return replaceCompiledBlock(previous, edit, change, node, parsed.node, text);
}

// Preserve the live editor node for selection and the freshly parsed node for
// future source mappings. Only addresses after the changed block move.
export function replaceCompiledBlock(
  previous: LatexVisualDocument,
  edit: LatexSourceEdit,
  change: Change,
  node: JSONContent,
  sourceNode: JSONContent,
  text: string,
): LatexVisualDocumentChange {
  const { position, tree, doc, after } = change;
  const old = previous.blocks[position]!;
  const source = edit.source.slice(0, old.from) + text + edit.source.slice(old.to);
  const block = { ...old, node, sourceNode, source: text, to: old.from + text.length };
  const next = replaceBlock(tree, position, block, after.nodeSize);
  return {
    source,
    edit,
    structural: false,
    projection: projectTree(previous, source, doc, next),
  };
}
