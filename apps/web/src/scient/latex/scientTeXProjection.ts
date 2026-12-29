import type { JSONContent } from "@tiptap/core";
import type { Transaction } from "@tiptap/pm/state";
import { latexPendingPositions } from "./latexPendingMarks";
import { latexPreambleEnd } from "./latexSourceSyntax";
import type { LatexSourceEdit } from "./latexSourceEditPlan";
import type { LatexVisualDocument, LatexVisualDocumentChange } from "./latexVisualDocument";
import { literalPatch } from "./scientTeXFragment";
import { visualDocumentJson } from "./visualDocumentJson";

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
  const { before, doc } = transaction;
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
    !plain(parsed.node, fragment.source) ||
    before.childCount !== previous.blocks.length ||
    doc.childCount !== before.childCount ||
    latexPendingPositions(before).size ||
    latexPendingPositions(doc).size
  )
    return null;

  const text =
    old.source.slice(0, patch.start - old.from) +
    patch.replacement +
    old.source.slice(patch.end - old.from);
  if (
    fragment.source !== text ||
    text.trim() !== text ||
    !before.child(position).sameMarkup(doc.child(position)) ||
    !plain(visualDocumentJson(before).content?.[position], old.source)
  )
    return null;
  for (let i = 0; i < doc.childCount; i++) {
    if (i !== position && before.child(i) !== doc.child(i)) return null;
  }
  const content = visualDocumentJson(doc);
  const node = content.content?.[position];
  if (!node || !plain(node, text)) return null;
  const source = edit.source.slice(0, old.from) + text + edit.source.slice(old.to);
  const delta = text.length - old.source.length;
  const blocks = previous.blocks.map((block, i) => {
    if (i === position)
      return { ...block, node, sourceNode: parsed.node, source: text, to: block.to + delta };
    return i > position && delta
      ? { ...block, from: block.from + delta, to: block.to + delta }
      : block;
  });
  return {
    source,
    edit,
    structural: false,
    projection: {
      ...previous,
      source,
      blocks,
      content: { ...previous.content, content: blocks.map((b) => b.node) },
    },
  };
}
