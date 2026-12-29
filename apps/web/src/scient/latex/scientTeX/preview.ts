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
  return { content, macros: math.macros, colors };
}
