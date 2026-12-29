import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { scientMarkdownSearchPlugin } from "../../markdownEditor/prosemirror/search";
import { isLatexBodyDefinition, isLatexLockedAtom } from "../latexVisualDocument";

/** A locked atom or a definition is a hard match boundary: Find and Replace never span one. */
function unlocked(doc: ProseMirrorNode, match: { readonly from: number; readonly to: number }) {
  let locked = false;
  doc.nodesBetween(match.from, match.to, (node) => {
    locked = locked || isLatexLockedAtom(node) || isLatexBodyDefinition(node);
    return !locked;
  });
  return !locked;
}

/**
 * Replace stays inside one visible text run: it never bridges an atom,
 * overwrites code or consumes formatting at a run's edge. Find shows the rest.
 */
export function replaceable(
  doc: ProseMirrorNode,
  match: { readonly from: number; readonly to: number },
) {
  const start = doc.resolve(match.from);
  const run = start.nodeAfter;
  return (
    ["paragraph", "heading"].includes(start.parent.type.name) &&
    !!run?.isText &&
    match.to - match.from <= run.nodeSize &&
    !run.marks.some((mark) => mark.type.name === "code") &&
    unlocked(doc, match)
  );
}

/** Reuse document-text search without sending search transactions through the save lane. */
export const LatexVisualSearch = Extension.create({
  name: "latexVisualSearch",
  addProseMirrorPlugins: () => [scientMarkdownSearchPlugin(unlocked, { blockLocal: true })],
});
