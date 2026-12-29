import { mathReadingPreview } from "./mathReadingPreview";
import type { JSONContent } from "@tiptap/core";
import { compileScientTeX } from "../latexVisualDocument";
import { visualSetup } from "./setup";

// Restrict passive fields to nodes the small inline renderer can actually display.
export function compilePreview(source: string, editor: boolean, rootSource: string = source) {
  const projection = compileScientTeX(source, 0, rootSource);
  const content = projection.content.content ?? [];
  const supported = (node: JSONContent): boolean =>
    ["text", "hardBreak", "latexInlineMath"].includes(String(node.type)) ||
    (editor &&
      node.type === "latexInlineCommand" &&
      (["ref", "eqref"].includes(String(node.attrs?.name)) ||
        (node.attrs?.name === "cite" && /^\\cite\{[^{}]+\}$/u.test(String(node.attrs.raw))))) ||
    ((node.type === "paragraph" ||
      (node.type === "latexScientific" && node.attrs?.layout?.kind === "contentGroup")) &&
      (node.content ?? []).every(supported));
  if (projection.rawBlocks || !content.every(supported)) return null;
  const { math, colors } = projection.setup ?? visualSetup(rootSource);
  // Inline previews expose only an occurrence ID. Reuse the parser's tree
  // without mutating any cached nodes or serializing the macro dictionary.
  const fields = new Map<string, string>();
  function project(node: JSONContent): JSONContent {
    if (node.type === "latexInlineMath") {
      const id = "inline-" + fields.size;
      fields.set(id, String(node.attrs?.tex ?? ""));
      return { type: node.type, attrs: { id }, ...(node.marks ? { marks: node.marks } : {}) };
    }
    return node.content ? { ...node, content: node.content.map(project) } : node;
  }
  return {
    content: content.map(project),
    draw(id: string, complete: (markup: string | null) => void) {
      const value = fields.get(id);
      return value === undefined
        ? () => {}
        : mathReadingPreview(value, false, math.macros, colors, complete);
    },
  };
}
