import type { LatexVisualSetup } from "./model";
import type { ProseRun, Reading } from "./view";
import { LATEX_CANVAS_TEXT_MARKS } from "../latexTextFormatting";
import { latexDirectionMark } from "../latexLanguage";
import { latexColorCss } from "../latexColorBoxes";
import { mathReadingPreview } from "./mathReadingPreview";
import type { JSONContent } from "@tiptap/core";
import { compileScientTeX } from "../latexVisualDocument";
import { visualSetup } from "./setup";

// Restrict passive fields to nodes the small inline renderer can actually display.
export function compilePreview(source: string, editor: boolean, rootSource: string = source) {
  const projection = compileScientTeX(source, 0, rootSource);
  if (projection.rawBlocks) return null;
  return previewNodes(
    projection.content.content ?? [],
    editor,
    projection.setup ?? visualSetup(rootSource),
  );
}

function previewNodes(content: JSONContent[], editor: boolean, setup: LatexVisualSetup) {
  const supported = (node: JSONContent): boolean =>
    ["text", "hardBreak", "latexInlineMath"].includes(String(node.type)) ||
    (editor &&
      node.type === "latexInlineCommand" &&
      (["ref", "eqref"].includes(String(node.attrs?.name)) ||
        (node.attrs?.name === "cite" && /^\\cite\{[^{}]+\}$/u.test(String(node.attrs.raw))))) ||
    ((node.type === "paragraph" ||
      (node.type === "latexScientific" && node.attrs?.layout?.kind === "contentGroup")) &&
      (node.content ?? []).every(supported));
  if (!content.every(supported)) return null;
  const { math, colors } = setup;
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

export function compileReading(
  source: string,
  rootSource?: string,
  reference?: (node: JSONContent) => ProseRun,
): Reading | null {
  return reading(compilePreview(source, !!reference, rootSource), reference);
}

// The compiler has already resolved markup and scope for document blocks.
export function readBlock(node: JSONContent, setup: LatexVisualSetup) {
  return reading(previewNodes([node], false, setup));
}

function reading(
  preview: ReturnType<typeof previewNodes>,
  reference?: (node: JSONContent) => ProseRun,
): Reading | null {
  if (!preview) return null;
  function project(node: JSONContent): ProseRun {
    if (node.type === "paragraph")
      return { kind: "group", children: (node.content ?? []).map(project) };
    if (node.type === "latexScientific") {
      const layout = node.attrs!.layout;
      return {
        kind: "group",
        children: (node.content ?? []).map(project),
        fontSize: layout.points
          ? `${(layout.points * 96) / 72.27}px`
          : layout.size
            ? `var(--scient-latex-size-${layout.size})`
            : undefined,
        fontWeight: layout.weight ? String(layout.weight) : undefined,
        fontStyle: layout.fontStyle,
        color: layout.color ? (latexColorCss(layout.color) ?? undefined) : undefined,
      };
    }
    let run: ProseRun =
      node.type === "hardBreak" ? { kind: "break" } : { kind: "text", text: node.text ?? "" };
    if (node.type === "latexInlineMath") run = { kind: "formula", id: node.attrs!.id };
    if (node.type === "latexInlineCommand" && reference) run = reference(node);
    for (const mark of node.marks ?? []) {
      const direction = latexDirectionMark(mark.type);
      const tag =
        mark.type === "bold"
          ? "strong"
          : mark.type === "italic"
            ? "em"
            : mark.type === "underline"
              ? "u"
              : mark.type === "code"
                ? "code"
                : undefined;
      run = {
        kind: "group",
        children: [run],
        ...(tag ? { tag } : {}),
        style: LATEX_CANVAS_TEXT_MARKS.find((item) => item.name === mark.type)?.style,
        color:
          mark.type === "latexColor"
            ? (latexColorCss(String(mark.attrs?.color ?? "")) ?? undefined)
            : undefined,
        direction: direction
          ? {
              name: direction.name,
              dir: direction.direction,
              lang: direction.language ? (direction.language === "hebrew" ? "he" : "en") : null,
            }
          : undefined,
      };
    }
    return run;
  }
  return {
    runs: preview.content.flatMap((node) =>
      node.type === "paragraph" ? (node.content ?? []).map(project) : [project(node)],
    ),
    draw: preview.draw,
  };
}
