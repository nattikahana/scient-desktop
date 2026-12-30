import { mathReadingPreview } from "./mathReadingPreview";
import { visualSetup } from "./setup";
import type { LatexVisualDocument } from "./model";
import type { FieldDocument, DisplayBlock, ParagraphPort, Reading } from "./view";
import { compileTable } from "./grid";
import { tableView } from "./tableView";
import { compileReading, readBlock } from "./preview";

// Keep one slot per compiler block, including unsupported content.
export function describeFields(
  doc: LatexVisualDocument,
  paragraphs: ParagraphPort,
  reveal: (position: number) => void,
): FieldDocument {
  const setup = doc.setup ?? visualSetup(doc.source);
  const positions = new Map<string, number>();
  const blocks = doc.blocks.map((block, position): DisplayBlock => {
    const id = "block-" + position;
    const { node } = block;
    const protectedBlock = { id, kind: "protected" } as const;
    positions.set(id, position);
    if (
      node.type === "paragraph" &&
      block.editable &&
      !node.attrs?.lockedSource &&
      node.content?.length === 1
    ) {
      const part = node.content[0]!;
      if (
        part.type === "text" &&
        !part.marks?.length &&
        part.text !== undefined &&
        part.text === block.source &&
        !/[\r\n]/u.test(part.text)
      )
        return { id, kind: "paragraph", text: part.text };
    }
    if (node.type === "latexDisplayMath" && typeof node.attrs?.tex === "string") {
      const value = node.attrs.tex;
      const { math, colors } = setup;
      return {
        id,
        kind: "reading",
        reading: {
          runs: [{ kind: "formula", id }],
          draw(key, complete) {
            return key === id
              ? mathReadingPreview(value, true, math.macros, colors, complete)
              : () => {};
          },
        },
      };
    }
    if (node.attrs?.kind === "table") {
      const grid = compileTable(node.attrs, doc.source);
      const { view, fields } = tableView(node.attrs, grid, null);
      const cells = new Map<string, Reading>();
      for (const [key, field] of fields) {
        if (field.kind === "caption" && !view.caption.present) continue;
        const value =
          field.kind === "cell"
            ? grid.rows[field.row]?.[field.column]
            : field.kind === "preview"
              ? field.text
              : String(node.attrs.caption ?? "");
        if (value === undefined) return protectedBlock;
        const content = compileReading(value, doc.source);
        if (!content) return protectedBlock;
        cells.set(key, content);
      }
      return {
        id,
        kind: "table",
        table: view,
        cells,
        columns: Math.max(1, view.columns.length),
      };
    }
    const content = readBlock(node, setup);
    return content ? { id, kind: "reading", reading: content } : protectedBlock;
  });
  return {
    blocks,
    paragraphs,
    reveal(id) {
      const index = positions.get(id);
      if (index !== undefined) reveal(index);
    },
  };
}
