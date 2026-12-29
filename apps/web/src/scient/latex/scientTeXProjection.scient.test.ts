import { Schema } from "@tiptap/pm/model";
import { EditorState } from "@tiptap/pm/state";
import { expect, it } from "vite-plus/test";
import { projectLatexVisualDocument } from "./latexVisualDocument";
import { projectRangeParagraph } from "./scientTeXProjection";

const schema = new Schema({
  nodes: { doc: { content: "paragraph+" }, paragraph: { content: "text*" }, text: {} },
  marks: { strong: {} },
});

function fixture() {
  const text = "Twin text.";
  const source =
    "\\documentclass{article}\r\n\\begin{document}\r\n" +
    [text, text, "End."].join("\r\n\r\n") +
    "\r\n\\end{document}";
  const previous = projectLatexVisualDocument(source);
  const doc = schema.nodeFromJSON(previous.content);
  const state = EditorState.create({ doc });
  const pos = doc.child(0).nodeSize + 3;
  const start = source.lastIndexOf(text) + 2;
  const edit = { source, patches: [{ start, end: start, expected: "", replacement: "xy" }] };
  const fragment = projectLatexVisualDocument("Twxyin text.");
  return { previous, edit, fragment, pos, state, start };
}

it("matches a full reading after changing only the second twin and shifts later addresses", () => {
  const { previous, edit, fragment, pos, state, start } = fixture();
  const change = projectRangeParagraph(
    previous,
    edit,
    state.tr.insertText("xy", pos),
    1,
    fragment,
  )!;
  expect(change.source).toBe(edit.source.slice(0, start) + "xy" + edit.source.slice(start));
  const fresh = projectLatexVisualDocument(change.source);
  const ranges = (doc: typeof previous) =>
    doc.blocks.map(({ from, to, source, editable, node }) => [
      from,
      to,
      source,
      editable,
      node.content,
    ]);
  expect(ranges(change.projection)).toEqual(ranges(fresh));
  expect(change.projection.blocks[0]).toBe(previous.blocks[0]);
  expect(change.projection.blocks[2]!.node).toBe(previous.blocks[2]!.node);
  expect(change.projection.blocks[1]!.id).toBe(previous.blocks[1]!.id);
  expect(previous.blocks[1]!.source).toBe("Twin text.");
});

it("requires agreement between the physical edit, parsed fragment and unmarked editor change", () => {
  const { previous, edit, fragment, pos, state } = fixture();
  const change = () => state.tr.insertText("xy", pos);
  expect(projectRangeParagraph(previous, edit, change(), 0, fragment)).toBeNull();
  expect(
    projectRangeParagraph(previous, edit, change(), 1, projectLatexVisualDocument("Wrong.")),
  ).toBeNull();
  expect(
    projectRangeParagraph(previous, edit, change().insertText("x", 2), 1, fragment),
  ).toBeNull();
  expect(
    projectRangeParagraph(
      previous,
      edit,
      change().addMark(pos, pos + 2, schema.mark("strong")),
      1,
      fragment,
    ),
  ).toBeNull();
  expect(
    projectRangeParagraph(previous, { ...edit, source: edit.source + " " }, change(), 1, fragment),
  ).toBeNull();
  expect(
    projectRangeParagraph(previous, edit, state.tr.insertText("yx", pos), 1, fragment),
  ).toBeNull();
});
