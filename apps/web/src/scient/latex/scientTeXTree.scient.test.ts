import { Schema } from "@tiptap/pm/model";
import { EditorState } from "@tiptap/pm/state";
import { expect, it, vi } from "vite-plus/test";
import { latexEditsAfter } from "./scientTeX/latexEditTracker";
import { projectLatexVisualDocument } from "./latexVisualDocument";
import { documentTree } from "./scientTeXDocument";
import { changedBlock } from "./scientTeXEdit";
import {
  blockAt,
  indexBlocks,
  materializeBlocks,
  replaceBlock,
  type BlockTree,
} from "./scientTeXTree";

const schema = new Schema({
  nodes: { doc: { content: "paragraph+" }, paragraph: { content: "text*" }, text: {} },
  marks: { strong: {} },
});

function paper(count: number) {
  const body = Array.from({ length: count }, () => "Twin.").join("\r\n\r\n");
  const projection = projectLatexVisualDocument(
    "\\documentclass{article}\r\n\\begin{document}\r\n" + body + "\r\n\\end{document}",
  );
  const doc = schema.nodeFromJSON(projection.content);
  const state = EditorState.create({ doc });
  const tree = documentTree(projection, doc)!;
  return { projection, state, doc, tree };
}

// Stop at shared subtrees. An array rebuild or a rewritten suffix cannot
// satisfy the bound even when its final positions happen to be correct.
function copies(old: BlockTree, next: BlockTree): number {
  if (old === next) return 0;
  if ("block" in old || "block" in next) return 1;
  return 1 + copies(old.left, next.left) + copies(old.right, next.right);
}

it.each([10, 300, 3000])("visits just the edited block after indexing %i blocks", (count) => {
  const { projection, state, doc, tree } = paper(count);
  const position = Math.floor(count / 2);
  const offset = doc.child(0).nodeSize * position;
  const first = projection.blocks[position]!;
  const tr = state.tr.insertText("x", offset + 2).insertText("y", offset + 3);
  const tracker = latexEditsAfter(null, [tr])!;
  using prior = vi.spyOn(doc, "child");
  using current = vi.spyOn(tr.doc, "child");
  const edit = changedBlock(tracker, projection)!;
  expect(edit.position).toBe(position);
  expect(edit.offset).toBe(offset);
  expect(prior.mock.calls).toEqual([[position]]);
  expect(current.mock.calls).toEqual([[position]]);
  const block = { ...first, source: "Txywin.", to: first.to + 2, node: edit.after.toJSON() };
  const next = replaceBlock(tree, position, block, edit.after.nodeSize);
  expect(copies(tree, next)).toBeLessThanOrEqual(1 + Math.ceil(Math.log2(count)));
  expect(blockAt(next, offset)?.block).toBe(block);
  const last = blockAt(next, next.editorSize - 1)!;
  expect(last.position).toBe(count - 1);
  expect(last.block.from).toBe(projection.blocks.at(-1)!.from + 2);
  expect(materializeBlocks(tree)).toEqual(projection.blocks);
  expect(materializeBlocks(next).at(-1)).toEqual(last.block);
});

it("rejects unknown positions, mismatched block counts, overlaps and cross-block steps", () => {
  const { projection, state, doc, tree } = paper(3);
  expect(blockAt(tree, -1)).toBeNull();
  expect(blockAt(tree, tree.editorSize)).toBeNull();
  expect(blockAt(tree, 1.5)).toBeNull();
  const first = projection.blocks[0]!;
  expect(() => replaceBlock(tree, tree.count, first, 1)).toThrow(RangeError);
  expect(() => replaceBlock(tree, 0, first, 0)).toThrow(RangeError);
  expect(indexBlocks(projection.blocks.slice(1), doc)).toBeNull();
  expect(indexBlocks(projection.blocks.with(1, projection.blocks[0]!), doc)).toBeNull();
  const other = doc.child(0).nodeSize + 2;
  for (const tr of [
    state.tr.insertText("x", other).insertText("z", 2),
    state.tr.insertText("x", other).addMark(1, 2, schema.mark("strong")),
    state.tr.split(3).join(4),
  ]) {
    expect(changedBlock(latexEditsAfter(null, [tr])!, projection)).toBeNull();
  }
});
